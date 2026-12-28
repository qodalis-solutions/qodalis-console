// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { defineExtension } from '../../extension/defineExtension';
import { chooseOption, chooseOptions, selectedText, fakeConsole, json, mountExtension, type FakeServer } from '../../testing';
import { SubmitButton } from '../SubmitButton';
import { custom } from '../rules';
import { useForm } from '../useForm';
import { registerSchemaChoices } from './choices';
import { SchemaForm } from './SchemaForm';
import { validateAgainstSchema, type JsonSchemaSubset } from './schema';

let unmount: (() => void) | undefined;
let requests: string[] = [];

afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
});

const CATALOG = { items: [
  { type: 'store:order.created', description: 'An order was placed', group: 'Store', source: 'store' },
  { type: 'store:order.paid', description: 'An order was paid', group: 'Store', source: 'store' },
], total: 2 };

// An older server: no choices route, the event types come from the catalog
const okServer: FakeServer = path => (path.includes('/events/catalog') ? json(CATALOG) : path.includes('/qcli/choices/') ? json({ error: 'not found' }, 404) : json([{ name: 'files:read', description: 'Read files', group: 'Files', surface: 'cli' }]));

function Host({ schema, initial = {}, extra }: { schema: JsonSchemaSubset; initial?: Record<string, unknown>; extra?: Partial<React.ComponentProps<typeof SchemaForm>> }) {
  const [value, setValue] = useState<Record<string, unknown>>(initial);
  return (
    <>
      <SchemaForm schema={schema} value={value} onChange={setValue} {...extra} />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </>
  );
}

async function mount(schema: JsonSchemaSubset, options: { server?: FakeServer; initial?: Record<string, unknown>; extra?: Partial<React.ComponentProps<typeof SchemaForm>> } = {}) {
  requests = [];
  const fake = fakeConsole('t', { server: options.server ?? okServer });
  unmount = await mountExtension(defineExtension(() => <Host schema={schema} initial={options.initial} extra={options.extra} />), fake.context);
  await act(async () => {});
  requests = fake.state.requests.map(r => r.path);
}

const value = () => JSON.parse(screen.getByTestId('value').textContent ?? '{}');
const type = (el: HTMLElement, text: string) => fireEvent.change(el, { target: { value: text } });
const object = (properties: Record<string, JsonSchemaSubset>, required?: string[]): JsonSchemaSubset => ({ type: 'object', properties, required });

describe('SchemaForm: one control per field kind', () => {
  it('a string is a text input labelled by its title, with the description and the default as placeholder', async () => {
    await mount(object({ name: { type: 'string', title: 'Name', description: 'Shown in lists', default: 'my flow' } }));
    const input = screen.getByLabelText('Name') as HTMLInputElement;
    expect(input.placeholder).toBe('my flow');
    expect(screen.getByText('Shown in lists')).toBeTruthy();
    type(input, 'x');
    expect(value()).toEqual({ name: 'x' });
  });

  it('the label falls back to the key and a required field is marked', async () => {
    await mount(object({ url: { type: 'string' } }, ['url']));
    const label = screen.getByText('url', { selector: 'label' });
    expect(label.textContent).toBe('url *');
  });

  it('an enum is a select', async () => {
    await mount(object({ method: { type: 'string', enum: ['GET', 'POST'], title: 'Method' } }));
    await chooseOption('Method', 'POST');
    expect(value()).toEqual({ method: 'POST' });
  });

  it('a number and an integer are number inputs; clearing removes the key', async () => {
    await mount(object({ retries: { type: 'integer', title: 'Retries', minimum: 0, maximum: 5 } }));
    const input = screen.getByLabelText('Retries') as HTMLInputElement;
    expect(input.type).toBe('number');
    type(input, '3');
    expect(value()).toEqual({ retries: 3 });
    type(input, '');
    expect(value()).toEqual({});
  });

  it('a boolean is a switch', async () => {
    await mount(object({ enabled: { type: 'boolean', title: 'Enabled' }, on: { type: 'boolean', title: 'On by default', default: true } }));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('switch', { name: 'Enabled' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('switch', { name: 'On by default' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('switch', { name: 'Enabled' }));
    expect(value()).toEqual({ enabled: true });
    expect(screen.getByRole('switch', { name: 'Enabled' }).getAttribute('aria-checked')).toBe('true');
  });

  it('an array of strings is a list editor with add and remove', async () => {
    await mount(object({ cases: { type: 'array', items: { type: 'string' }, title: 'Cases' } }), { initial: { cases: ['a'] } });
    fireEvent.click(screen.getByRole('button', { name: 'Add cases' }));
    type(screen.getByLabelText('cases 2'), 'b');
    expect(value()).toEqual({ cases: ['a', 'b'] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove cases 1' }));
    expect(value()).toEqual({ cases: ['b'] });
  });

  it('list and map buttons use the field title, not its key', async () => {
    await mount(object({ expectStatus: { type: 'array', items: { type: 'integer' }, title: 'Expected status' }, headers: { type: 'object', additionalProperties: { type: 'string' }, title: 'HTTP headers' }, plain: { type: 'array', items: { type: 'string' } } }));
    expect(screen.getByRole('button', { name: 'Add expected status' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add HTTP headers' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add plain' })).toBeTruthy();
  });

  it('a key/value map follows the value when it is changed from outside (undo), and keeps a row with no key yet', async () => {
    function Undoable() {
      const [value, setValue] = useState<Record<string, unknown>>({ vars: { x: '1' } });
      return (
        <>
          <SchemaForm schema={object({ vars: { type: 'object', additionalProperties: { type: 'string' }, title: 'Variables' } })} value={value} onChange={setValue} />
          <button type="button" onClick={() => setValue({})}>undo</button>
          <output data-testid="value">{JSON.stringify(value)}</output>
        </>
      );
    }
    requests = [];
    const fake = fakeConsole('t', { server: okServer });
    unmount = await mountExtension(defineExtension(() => <Undoable />), fake.context);
    await act(async () => {});
    expect((screen.getByLabelText('variables key 1') as HTMLInputElement).value).toBe('x');
    // a row whose key is still empty stays while the person types the value
    fireEvent.click(screen.getByRole('button', { name: 'Add variables' }));
    expect(screen.getByLabelText('variables key 2')).toBeTruthy();
    type(screen.getByLabelText('variables value 2'), 'v');
    expect(screen.getByLabelText('variables key 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'undo' }));
    expect(screen.queryByLabelText('variables key 1')).toBeNull();
    expect(screen.queryByLabelText('variables key 2')).toBeNull();
  });

  it('a list of text accepts numbers, keeps them numbers until touched, and typed values stay text', async () => {
    const schema = object({ codes: { type: 'array', items: { type: 'string' }, title: 'Codes' } });
    expect(validateAgainstSchema(schema, { codes: [200, '2xx'] })).toEqual({});
    expect(validateAgainstSchema(schema, { codes: [true] })).toEqual({ codes: { key: 'schemaItemsText' } });
    expect(validateAgainstSchema(schema, { codes: [{ a: 1 }] })).toEqual({ codes: { key: 'schemaItemsText' } });
    await mount(schema, { initial: { codes: [200, '2xx'] } });
    expect((screen.getByLabelText('codes 1') as HTMLInputElement).value).toBe('200');
    type(screen.getByLabelText('codes 2'), '3xx');
    expect(value()).toEqual({ codes: [200, '3xx'] });
    type(screen.getByLabelText('codes 1'), '204');
    expect(value()).toEqual({ codes: ['204', '3xx'] });
  });

  it('a list of integers keeps numbers', async () => {
    await mount(object({ expectStatus: { type: 'array', items: { type: 'integer' } } }));
    fireEvent.click(screen.getByRole('button', { name: 'Add expectStatus' }));
    type(screen.getByLabelText('expectStatus 1'), '204');
    expect(value()).toEqual({ expectStatus: [204] });
  });

  it('an object of strings is a key-value editor that can switch to JSON', async () => {
    await mount(object({ headers: { type: 'object', title: 'Headers' } }), { initial: { headers: { Accept: 'json' } } });
    type(screen.getByLabelText('headers value 1'), 'text');
    expect(value()).toEqual({ headers: { Accept: 'text' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add headers' }));
    type(screen.getByLabelText('headers key 2'), 'X-Id');
    type(screen.getByLabelText('headers value 2'), '1');
    expect(value()).toEqual({ headers: { Accept: 'text', 'X-Id': '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    expect((screen.getByLabelText('Headers') as HTMLTextAreaElement).value).toContain('"X-Id": "1"');
  });

  it('an object with other values than strings is a JSON textarea', async () => {
    await mount(object({ data: { type: 'object', title: 'Data' } }), { initial: { data: { n: 1 } } });
    const area = screen.getByLabelText('Data') as HTMLTextAreaElement;
    expect(area.tagName).toBe('TEXTAREA');
    type(area, '{"n": 2}');
    expect(value()).toEqual({ data: { n: 2 } });
    type(area, '{"n":');
    expect(typeof value().data).toBe('string');
  });

  it('format json is a JSON textarea', async () => {
    await mount(object({ body: { type: 'string', format: 'json', title: 'Body' } }));
    type(screen.getByLabelText('Body'), '[1]');
    expect(value()).toEqual({ body: [1] });
  });

  it('a format sql is the SQL editor: it keeps what is typed and has no variables menu', async () => {
    await mount(object({ sql: { type: 'string', format: 'sql', title: 'SQL' } }), { extra: { variables: [{ path: 'trigger.input', label: 'Input' }] } });
    // the editor loads on demand; a text area stands in meanwhile
    fireEvent.change(await screen.findByLabelText('SQL'), { target: { value: 'select 1' } });
    expect(value()).toEqual({ sql: 'select 1' });
    expect(screen.queryByRole('button', { name: /Variables/ })).toBeNull();
  });

  it('multiline is a textarea', async () => {
    await mount(object({ message: { type: 'string', format: 'multiline', title: 'Message' } }));
    expect(screen.getByLabelText('Message').tagName).toBe('TEXTAREA');
  });

  it('cron and duration show their format as a hint', async () => {
    await mount(object({ cron: { type: 'string', format: 'cron', title: 'Cron' }, wait: { type: 'string', format: 'duration', title: 'Wait' } }));
    expect(screen.getByLabelText('Cron').getAttribute('title')).toMatch(/Five fields/);
    expect(screen.getByLabelText('Wait').getAttribute('title')).toMatch(/ms, s, m, h or d/);
  });

  it('command is a text input and time-zone a searchable zone select', async () => {
    await mount(object({ command: { type: 'string', format: 'command', title: 'Command' }, tz: { type: 'string', format: 'time-zone', title: 'Zone' } }));
    type(screen.getByLabelText('Command'), 'echo hi');
    expect(screen.getByLabelText('Command').className).toContain('font-mono');
    expect(screen.getByLabelText('Zone').textContent).toContain('UTC (default)');
    await chooseOption('Zone', /^Europe\/Berlin \(UTC\+[12]\)$/);
    expect(value()).toEqual({ command: 'echo hi', tz: 'Europe/Berlin' });
    expect(screen.getByLabelText('Zone').textContent).toMatch(/Europe\/Berlin \(UTC\+[12]\)/);
  });

  it('a time zone the list lacks stays as it is', async () => {
    await mount(object({ tz: { type: 'string', format: 'time-zone', title: 'Zone' } }), { initial: { tz: 'Asia/Calcutta_Old' } });
    expect(screen.getByLabelText('Zone').textContent).toContain('Asia/Calcutta_Old');
    expect(value()).toEqual({ tz: 'Asia/Calcutta_Old' });
  });

  it('a permission field is the kit permission select', async () => {
    await mount(object({ requiredPermission: { type: 'string', format: 'permission', title: 'Permission' } }));
    await chooseOption('Permission', 'Read files');
    expect(value()).toEqual({ requiredPermission: 'files:read' });
  });

  it('unknown schema keywords render a JSON textarea instead of failing', async () => {
    await mount(object({ weird: { type: 'tuple' as string, title: 'Weird' }, anyOf: { title: 'Any' } }));
    expect(screen.getByLabelText('Weird').tagName).toBe('TEXTAREA');
    expect(screen.getByLabelText('Any').tagName).toBe('TEXTAREA');
  });
});

describe('expression and template fields', () => {
  const variables = [{ path: 'trigger.data.id' }, { path: 'steps.fetch.output.status', label: 'Fetch status', type: 'number' }];

  it('an expression field shows the variables available at this node and inserts the chosen path', async () => {
    await mount(object({ condition: { type: 'string', format: 'expression', title: 'Condition' } }), { initial: { condition: 'a > ' }, extra: { variables } });
    fireEvent.click(screen.getByRole('button', { name: /Variables/ }));
    const items = screen.getAllByRole('menuitem').map(i => i.textContent);
    expect(items).toEqual(['trigger.data.id', 'Fetch status (steps.fetch.output.status)']);
    fireEvent.click(screen.getByRole('menuitem', { name: /Fetch status/ }));
    expect(value()).toEqual({ condition: 'a > steps.fetch.output.status' });
  });

  it('a map of text offers the variables menu for each value and appends {{ path }} to it', async () => {
    await mount(object({ match: { type: 'object', additionalProperties: { type: 'string' }, title: 'Match' } }), { initial: { match: { 'data.jobId': 'x-' } }, extra: { variables } });
    fireEvent.click(screen.getByRole('button', { name: /Variables/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'trigger.data.id' }));
    expect(value()).toEqual({ match: { 'data.jobId': 'x-{{ trigger.data.id }}' } });
  });

  it('a template field inserts {{ path }} at the cursor', async () => {
    await mount(object({ url: { type: 'string', title: 'Url' } }), { initial: { url: 'https://x/' }, extra: { variables } });
    const input = screen.getByLabelText('Url') as HTMLInputElement;
    input.setSelectionRange(10, 10);
    fireEvent.click(screen.getByRole('button', { name: /Variables/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'trigger.data.id' }));
    expect(value()).toEqual({ url: 'https://x/{{ trigger.data.id }}' });
  });

  it('no variables menu without variables', async () => {
    await mount(object({ url: { type: 'string', title: 'Url' } }));
    expect(screen.queryByRole('button', { name: /Variables/ })).toBeNull();
  });
});

describe('event-type field', () => {
  const schema = object({ event: { type: 'string', format: 'event-type', title: 'Event' } });

  it('lists the catalog and still takes a value that is not listed', async () => {
    await mount(schema);
    expect(requests).toContain('/api/v1/qcli/events/catalog?size=100');
    await chooseOption('Event', 'store:order.paid');
    expect(value()).toEqual({ event: 'store:order.paid' });
    fireEvent.click(screen.getByRole('combobox', { name: 'Event' }));
    type(screen.getByRole('combobox', { name: /Search/ }), 'store:*');
    fireEvent.click(screen.getByRole('option', { name: /store:\*/ }));
    expect(value()).toEqual({ event: 'store:*' });
  });

  it('falls back to a text input when the request fails', async () => {
    await mount(schema, { server: () => json({ error: 'no' }, 500) });
    const input = screen.getByLabelText('Event') as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    type(input, 'ns:*');
    expect(value()).toEqual({ event: 'ns:*' });
  });

  it('falls back to a text input when the catalog is empty', async () => {
    await mount(schema, { server: () => json({ items: [], total: 0 }) });
    expect((screen.getByLabelText('Event') as HTMLInputElement).tagName).toBe('INPUT');
  });
});

describe('errors and disabled', () => {
  it('shows server-side errors under their fields', async () => {
    await mount(object({ url: { type: 'string', title: 'Url' }, n: { type: 'number', title: 'N' } }), { extra: { errors: { url: 'Host not allowed' } } });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Host not allowed');
    expect(screen.getByLabelText('Url').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Url').getAttribute('aria-describedby')).toBe(alert.id);
    expect(screen.getByLabelText('N').getAttribute('aria-invalid')).toBe('false');
  });

  it('disabled disables every control', async () => {
    const schema = object({
      a: { type: 'string', title: 'A' }, b: { type: 'integer', title: 'B' }, c: { type: 'boolean', title: 'C' },
      d: { type: 'string', enum: ['x'], title: 'D' }, e: { type: 'array', items: { type: 'string' }, title: 'E' },
      f: { type: 'object', title: 'F' }, g: { type: 'string', format: 'multiline', title: 'G' }, h: { type: 'string', format: 'json', title: 'H' },
      i: { type: 'string', format: 'event-type', title: 'I' }, j: { type: 'string', format: 'permission', title: 'J' },
    });
    await mount(schema, { initial: { e: ['q'], f: { k: 'v' } }, extra: { disabled: true, variables: [{ path: 'x' }] } });
    const controls = [...document.querySelectorAll('input, textarea, button')] as HTMLButtonElement[];
    expect(controls.length).toBeGreaterThan(10);
    expect(controls.filter(c => !c.disabled).map(c => c.outerHTML)).toEqual([]);
  });
});

describe('texts', () => {
  it('shows the form and its errors in the kit language', async () => {
    requests = [];
    const fake = fakeConsole('t', { server: okServer, language: 'de' });
    const schema = object({ cases: { type: 'array', items: { type: 'string' }, title: 'Cases' }, n: { type: 'number', title: 'N' } });
    unmount = await mountExtension(defineExtension(() => <Host schema={schema} extra={{ errors: { n: { key: 'formNumber' } } }} />), fake.context);
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Cases hinzufügen' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Gib eine Zahl ein');
  });
});

describe('a real schema: action.http', () => {
  const http: JsonSchemaSubset = {
    type: 'object',
    required: ['url'],
    properties: {
      method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'], default: 'GET', title: 'Method' },
      url: { type: 'string', title: 'Url' },
      headers: { type: 'object', title: 'Headers' },
      body: { type: 'string', format: 'multiline', title: 'Body' },
      expectStatus: { type: 'array', items: { type: 'integer' }, title: 'Expected status' },
    },
  };

  it('renders every setting and produces the config', async () => {
    await mount(http, { extra: { variables: [{ path: 'trigger.data.id' }] } });
    await chooseOption('Method', 'POST');
    type(screen.getByLabelText(/^Url/), 'https://api.test/{{ trigger.data.id }}');
    fireEvent.click(screen.getByRole('button', { name: 'Add headers' }));
    type(screen.getByLabelText('headers key 1'), 'Accept');
    type(screen.getByLabelText('headers value 1'), 'json');
    type(screen.getByLabelText('Body'), '{"a":1}');
    fireEvent.click(screen.getByRole('button', { name: 'Add expected status' }));
    type(screen.getByLabelText('expected status 1'), '201');
    expect(value()).toEqual({ method: 'POST', url: 'https://api.test/{{ trigger.data.id }}', headers: { Accept: 'json' }, body: '{"a":1}', expectStatus: [201] });
    expect(validateAgainstSchema(http, value())).toEqual({});
  });
});

describe('with useForm', () => {
  const schema = object({ url: { type: 'string', title: 'Url' }, every: { type: 'string', format: 'duration', title: 'Every' } }, ['url']);

  function Wired() {
    const form = useForm({
      initial: { config: {} as Record<string, unknown> },
      rules: { config: custom<Record<string, unknown>>(v => Object.values(validateAgainstSchema(schema, v))[0]) },
    });
    return (
      <form id={form.formId}>
        <SchemaForm schema={schema} value={form.values.config} onChange={v => form.setValue('config', v)} errors={validateAgainstSchema(schema, form.values.config)} />
        <SubmitButton form={form}>Save</SubmitButton>
      </form>
    );
  }

  it('keeps Save disabled while the value is invalid', async () => {
    requests = [];
    const fake = fakeConsole('t', { server: okServer });
    unmount = await mountExtension(defineExtension(() => <Wired />), fake.context);
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    type(screen.getByLabelText(/Url/), 'https://x');
    expect(save.disabled).toBe(false);
    type(screen.getByLabelText('Every'), 'soon');
    expect(save.disabled).toBe(true);
    expect(within(screen.getByRole('alert').parentElement!).getByRole('alert').textContent).toMatch(/ms, s, m, h or d/);
    type(screen.getByLabelText('Every'), '30s');
    expect(save.disabled).toBe(false);
  });
});

describe('SchemaForm: choices a page registers for a format', () => {
  const schema = object({ pick: { type: 'string', format: 'thing', title: 'Pick' } });
  let off: (() => void) | undefined;
  afterEach(() => off?.());

  it('a registered format is a searchable list of the loader\u2019s choices; typed text is still accepted', async () => {
    const asked: string[] = [];
    off = registerSchemaChoices('thing', async ({ q }) => { asked.push(q); return [{ value: 'a1', label: 'Alpha', description: 'a1' }, { value: 'b2', label: 'Beta', description: 'b2' }]; });
    await mount(schema);
    expect(asked).toEqual(['']);
    await chooseOption('Pick', 'Beta');
    expect(value()).toEqual({ pick: 'b2' });
    expect(screen.getByLabelText('Pick').textContent).toContain('Beta');
  });

  it('is plain text when the loader fails, and without a loader', async () => {
    off = registerSchemaChoices('thing', async () => { throw new Error('no plugin'); });
    await mount(schema);
    await act(async () => {});
    expect((screen.getByLabelText('Pick') as HTMLInputElement).tagName).toBe('INPUT');
    off();
    cleanup();
    unmount?.();
    await mount(schema);
    expect((screen.getByLabelText('Pick') as HTMLInputElement).tagName).toBe('INPUT');
  });
});

describe('validateAgainstSchema', () => {
  const schema = object({
    name: { type: 'string' }, n: { type: 'number', minimum: 1, maximum: 10 }, i: { type: 'integer' }, on: { type: 'boolean' },
    mode: { type: 'string', enum: ['a', 'b'] }, tags: { type: 'array', items: { type: 'string' } },
    cron: { type: 'string', format: 'cron' }, wait: { type: 'string', format: 'duration' }, tz: { type: 'string', format: 'time-zone' },
    body: { type: 'string', format: 'json' }, expr: { type: 'string', format: 'expression' }, tpl: { type: 'string' },
  }, ['name']);

  it('required fields report their names', () => {
    expect(validateAgainstSchema(schema, {})).toEqual({ name: { key: 'formRequired' } });
    expect(validateAgainstSchema(schema, { name: '' })).toEqual({ name: { key: 'formRequired' } });
    expect(validateAgainstSchema(schema, { name: null })).toEqual({ name: { key: 'formRequired' } });
    expect(validateAgainstSchema(object({ l: { type: 'array', items: { type: 'string' } }, m: { type: 'string' } }, ['l', 'm']), { l: [] })).toEqual({ l: { key: 'formRequired' }, m: { key: 'formRequired' } });
  });

  it('optional blank fields are fine', () => {
    expect(validateAgainstSchema(schema, { name: 'x', n: undefined, cron: '' })).toEqual({});
  });

  it('checks types', () => {
    expect(validateAgainstSchema(schema, { name: 5, n: 'abc', i: 1.5, on: 'yes', tags: 'a' })).toEqual({
      name: { key: 'schemaText' }, n: { key: 'formNumber' }, i: { key: 'formInteger' }, on: { key: 'schemaBoolean' }, tags: { key: 'schemaList' },
    });
  });

  it('checks enum, minimum and maximum', () => {
    expect(validateAgainstSchema(schema, { name: 'x', mode: 'c', n: 0 })).toEqual({ mode: { key: 'schemaPickListed' }, n: { key: 'formMin', params: { min: 1 } } });
    expect(validateAgainstSchema(schema, { name: 'x', n: 11 })).toEqual({ n: { key: 'formMax', params: { max: 10 } } });
    expect(validateAgainstSchema(schema, { name: 'x', mode: 'a', n: 10 })).toEqual({});
  });

  it('checks cron, duration, time zone and JSON', () => {
    const bad = validateAgainstSchema(schema, { name: 'x', cron: '* * *', wait: '5 minutes', tz: 'Mars/Base', body: '{oops' });
    expect(Object.keys(bad).sort()).toEqual(['body', 'cron', 'tz', 'wait']);
    expect(bad.body).toEqual({ key: 'formJson' });
    expect(bad.cron).toEqual({ key: 'schemaCronHint' });
    expect(validateAgainstSchema(schema, { name: 'x', cron: '0 9 * * 1-5', wait: '250ms', tz: 'Europe/Berlin', body: '{"a":1}' })).toEqual({});
    expect(validateAgainstSchema(schema, { name: 'x', wait: '2d' })).toEqual({});
  });

  it('accepts only digits, *, /, , and - in five cron fields', () => {
    const cron = (text: string) => validateAgainstSchema(object({ c: { type: 'string', format: 'cron' } }), { c: text }).c;
    expect(cron('0 9 * * 1-5')).toBeUndefined();
    expect(cron('*/15 * * * *')).toBeUndefined();
    expect(cron('0,30 9-17 * * *')).toBeUndefined();
    expect(cron('0 9 * * MON')).toBeDefined();
    expect(cron('0 0 L * *')).toBeDefined();
    expect(cron('0 0 ? * *')).toBeDefined();
    expect(cron('0 0 * * 1#2')).toBeDefined();
    expect(cron('0 0 * * * *')).toBeDefined();
    expect(cron('0 0 * *')).toBeDefined();
  });

  it('does not check expression or template syntax', () => {
    expect(validateAgainstSchema(schema, { name: 'x', expr: '((( nonsense', tpl: '{{ unclosed' })).toEqual({});
  });

  it('reports an object field holding text that is not JSON', () => {
    expect(validateAgainstSchema(object({ h: { type: 'object' } }), { h: '{oops' })).toEqual({ h: { key: 'formJson' } });
  });

  it('accepts a number typed as text', () => {
    expect(validateAgainstSchema(schema, { name: 'x', n: '5' })).toEqual({});
  });
});

describe('SchemaForm: an object with named members is a group', () => {
  const cache = { type: 'object', title: 'Cache the result', description: 'Keeps a result', properties: { key: { type: 'string', title: 'Key' }, ttlSeconds: { type: 'integer', title: 'Lifetime (seconds)', minimum: 1, maximum: 86400 } }, required: ['key', 'ttlSeconds'] } satisfies JsonSchemaSubset;
  const schema = object({ url: { type: 'string', title: 'URL' }, cache });

  it('is collapsed while empty, holds a form of its own and writes one object', async () => {
    await mount(schema);
    const details = screen.getByText('Cache the result', { selector: 'summary' }).closest('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    fireEvent.click(screen.getByText('Cache the result', { selector: 'summary' }));
    type(screen.getByLabelText(/^Key/), '{{ trigger.input.code }}');
    type(screen.getByLabelText(/^Lifetime/), '60');
    expect(value()).toEqual({ cache: { key: '{{ trigger.input.code }}', ttlSeconds: 60 } });
    type(screen.getByLabelText(/^Key/), '');
    type(screen.getByLabelText(/^Lifetime/), '');
    expect(value()).toEqual({});
  });

  it('is open when it has a value, and shows a server problem inside it', async () => {
    await mount(schema, { initial: { cache: { key: 'k', ttlSeconds: 5 } }, extra: { errors: { cache: 'only GET requests can be cached' } } });
    const details = screen.getByText('Cache the result', { selector: 'summary' }).closest('details') as HTMLDetailsElement;
    expect(details.open).toBe(true);
    expect((screen.getByLabelText(/^Key/) as HTMLInputElement).value).toBe('k');
    expect(screen.getByRole('alert').textContent).toBe('only GET requests can be cached');
  });

  it('is checked member by member: nothing when absent, the first problem when typed into', () => {
    expect(validateAgainstSchema(schema, {})).toEqual({});
    expect(validateAgainstSchema(schema, { cache: { key: 'k' } })).toEqual({ cache: { key: 'formRequired' } });
    expect(validateAgainstSchema(schema, { cache: { key: 'k', ttlSeconds: 0 } })).toEqual({ cache: { key: 'formMin', params: { min: 1 } } });
    expect(validateAgainstSchema(schema, { cache: { key: 'k', ttlSeconds: 60 } })).toEqual({});
  });
});

describe('SchemaForm: only a closed object is a group', () => {
  const members = { a: { type: 'string', title: 'A' }, b: { type: 'string', title: 'B' } } satisfies Record<string, JsonSchemaSubset>;

  it('an object with additionalProperties false is a group', async () => {
    await mount(object({ o: { type: 'object', title: 'Closed', properties: members, additionalProperties: false } }));
    expect(screen.getByText('Closed', { selector: 'summary' })).toBeTruthy();
  });

  it('an object with additionalProperties true stays a key/value editor with declared and extra keys', async () => {
    await mount(object({ o: { type: 'object', title: 'Open', properties: members, additionalProperties: true } }), { initial: { o: { a: '1', extra: '2' } } });
    expect(screen.queryByText('Open', { selector: 'summary' })).toBeNull();
    const keys = screen.getAllByPlaceholderText(/key/i).map(el => (el as HTMLInputElement).value);
    expect(keys).toEqual(['a', 'extra']);
  });

  it('an optional map set to {} does not block Save, and a required one accepts it as the server does', () => {
    const map = (required: string[]) => object({ headers: { type: 'object', additionalProperties: true } }, required);
    expect(validateAgainstSchema(map([]), { headers: {} })).toEqual({});
    expect(validateAgainstSchema(map(['headers']), { headers: {} })).toEqual({});
    expect(validateAgainstSchema(map(['headers']), {})).toEqual({ headers: { key: 'formRequired' } });
  });

  it('a group stored as {} is checked member by member like the server does, optional or not', () => {
    const group = { type: 'object', properties: { a: { type: 'string' } }, required: ['a'], additionalProperties: false } satisfies JsonSchemaSubset;
    expect(validateAgainstSchema(object({ o: group }), { o: {} })).toEqual({ o: { key: 'formRequired' } });
    expect(validateAgainstSchema(object({ o: group }, ['o']), { o: {} })).toEqual({ o: { key: 'formRequired' } });
    // a group without required members is fine as {}
    expect(validateAgainstSchema(object({ o: { ...group, required: [] } }), { o: {} })).toEqual({});
    // absent stays absent: an untouched optional group is not a problem
    expect(validateAgainstSchema(object({ o: group }), {})).toEqual({});
  });
});

describe('choices that depend on other settings, lists of choices, and lists of fixed values', () => {
  let off: (() => void) | undefined;
  afterEach(() => off?.());
  const object2 = (properties: Record<string, JsonSchemaSubset>): JsonSchemaSubset => ({ type: 'object', properties });

  it('the loader gets the form\u2019s values and asks again when what it depends on changes', async () => {
    const asked: Array<{ q: string; project: unknown }> = [];
    off = registerSchemaChoices(
      'thing-status',
      async ({ q, values }) => { asked.push({ q, project: values.project }); return [{ value: `${values.project}-open`, label: `Open of ${values.project}` }]; },
      { depends: values => String(values.project ?? '') },
    );
    await mount(object2({ project: { type: 'string', title: 'Project' }, status: { type: 'string', title: 'Status', format: 'thing-status' } }), { initial: { project: 'AA' } });
    expect(asked).toEqual([{ q: '', project: 'AA' }]);
    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'BB' } });
    await act(async () => {});
    expect(asked.at(-1)).toEqual({ q: '', project: 'BB' });
    await chooseOption('Status', 'Open of BB');
    expect(value()).toEqual({ project: 'BB', status: 'BB-open' });
  });

  it('a list setting with a registered format is a searchable multi choice; typed text is added', async () => {
    off = registerSchemaChoices('thing-people', async () => [{ value: 'u1', label: 'Ann' }, { value: 'u2', label: 'Bob' }]);
    await mount(object2({ who: { type: 'array', title: 'Who', items: { type: 'string' }, format: 'thing-people' } }));
    await chooseOptions('Who', ['Ann', 'Bob']);
    expect(value()).toEqual({ who: ['u1', 'u2'] });
    expect(selectedText('Who')).toEqual(['Ann', 'Bob']);
  });

  it('says quietly that the list is not available when its loader fails and the format asks for the note', async () => {
    off = registerSchemaChoices('thing-people', async () => { throw new Error('403'); }, { note: true });
    await mount(object2({ who: { type: 'array', title: 'Who', items: { type: 'string' }, format: 'thing-people' }, one: { type: 'string', title: 'One', format: 'thing-people' } }));
    await act(async () => {});
    expect(screen.getAllByText('The list could not be loaded: type the values yourself.')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Add who' })).toBeTruthy();
  });

  it('a list whose items are an enum is a group of checkboxes', async () => {
    await mount(object2({ on: { type: 'array', title: 'On', items: { type: 'string', enum: ['created', 'moved'] } } }));
    fireEvent.click(screen.getByLabelText('moved'));
    expect(value()).toEqual({ on: ['moved'] });
    fireEvent.click(screen.getByLabelText('created'));
    expect(value()).toEqual({ on: ['created', 'moved'] });
    fireEvent.click(screen.getByLabelText('moved'));
    expect(value()).toEqual({ on: ['created'] });
    fireEvent.click(screen.getByLabelText('created'));
    expect(value()).toEqual({});
  });

  it('checks the items of an enum list', () => {
    const schema = object2({ on: { type: 'array', items: { type: 'string', enum: ['a', 'b'] } } });
    expect(validateAgainstSchema(schema, { on: ['a', 'c'] })).toEqual({ on: { key: 'schemaPickListed' } });
    expect(validateAgainstSchema(schema, { on: ['a', 'b'] })).toEqual({});
  });
});

describe('choices that read the flow around the step, and a chooser when the context is unknown', () => {
  let off: (() => void) | undefined;
  let offProject: (() => void) | undefined;
  afterEach(() => { off?.(); offProject?.(); });
  const object3 = (properties: Record<string, JsonSchemaSubset>): JsonSchemaSubset => ({ type: 'object', properties });
  const FLOW = { nodeId: 'move', trigger: { type: 'trigger.task', config: { project: 'AA' } }, nodes: [{ id: 'make', type: 'tasks.create', config: { project: 'BB' } }] };

  it('the loader gets a read-only view of the flow, and its dependency too', async () => {
    const seen: unknown[] = [];
    off = registerSchemaChoices('thing-status', async ({ flow }) => { seen.push(flow); return []; }, { depends: (_values, flow) => String(flow?.trigger?.config.project ?? '') });
    await mount(object3({ status: { type: 'string', title: 'Status', format: 'thing-status' } }), { extra: { flow: FLOW } });
    expect(seen).toEqual([FLOW]);
  });

  it('shows a chooser above the field while the context is unknown; what it picks goes to the loader and is not part of the settings', async () => {
    const asked: Array<string | undefined> = [];
    offProject = registerSchemaChoices('thing-project', async () => [{ value: 'AA', label: 'AA · Alpha' }, { value: 'BB', label: 'BB · Beta' }]);
    off = registerSchemaChoices(
      'thing-status',
      async ({ chosen }) => { asked.push(chosen); return chosen ? [{ value: `${chosen}-open`, label: `Open of ${chosen}` }] : []; },
      { depends: (_v, _f, chosen) => chosen ?? '', chooser: { format: 'thing-project', label: () => 'Statuses of project …', needed: values => !values.project } },
    );
    await mount(object3({ project: { type: 'string', title: 'Project' }, status: { type: 'string', title: 'Status', format: 'thing-status' } }));
    expect(asked).toEqual([undefined]);
    await chooseOption('Statuses of project …', 'AA · Alpha');
    await act(async () => {});
    expect(asked.at(-1)).toBe('AA');
    await chooseOption('Status', 'Open of AA');
    expect(value()).toEqual({ status: 'AA-open' });
    // a project written in the settings makes the chooser unnecessary
    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'CC' } });
    await act(async () => {});
    expect(screen.queryByLabelText('Statuses of project …')).toBeNull();
  });

  it('shows one chooser for the fields of a form that need the same one, and the pick serves them all', async () => {
    const asked: Array<[string, string | undefined]> = [];
    offProject = registerSchemaChoices('thing-project', async () => [{ value: 'AA', label: 'AA · Alpha' }]);
    const off2 = registerSchemaChoices(
      'thing-labels',
      async ({ chosen }) => { asked.push(['labels', chosen]); return chosen ? [{ value: 'bug', label: 'bug' }] : []; },
      { depends: (_v, _f, chosen) => chosen ?? '', chooser: { format: 'thing-project', label: () => 'Labels of project …', needed: () => true } },
    );
    off = registerSchemaChoices(
      'thing-status',
      async ({ chosen }) => { asked.push(['status', chosen]); return chosen ? [{ value: 'open', label: 'open' }] : []; },
      { depends: (_v, _f, chosen) => chosen ?? '', chooser: { format: 'thing-project', label: () => 'Statuses of project …', needed: () => true } },
    );
    try {
      await mount(object3({ status: { type: 'string', title: 'Status', format: 'thing-status' }, labels: { type: 'array', title: 'Labels', items: { type: 'string' }, format: 'thing-labels' } }));
      // the first field that needs the chooser shows it; the second has none of its own
      expect(screen.getAllByRole('combobox', { name: /of project …/ })).toHaveLength(1);
      await chooseOption('Statuses of project …', 'AA · Alpha');
      await act(async () => {});
      expect(asked.at(-1)).toEqual(['labels', 'AA']);
      await chooseOptions('Labels', ['bug']);
      expect(value()).toEqual({ labels: ['bug'] });
    } finally { off2(); }
  });
});
