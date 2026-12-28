// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { defineExtension } from '../../extension/defineExtension';
import { chooseOption, chooseOptions, fakeConsole, json, mountExtension, type FakeServer } from '../../testing';
import { registerSchemaChoices } from './choices';
import { SchemaForm } from './SchemaForm';
import type { JsonSchemaSubset } from './schema';

let unmount: (() => void) | undefined;
let requests: string[] = [];
afterEach(() => { unmount?.(); unmount = undefined; cleanup(); });

function Host({ schema, initial = {}, extra }: { schema: JsonSchemaSubset; initial?: Record<string, unknown>; extra?: Partial<React.ComponentProps<typeof SchemaForm>> }) {
  const [value, setValue] = useState<Record<string, unknown>>(initial);
  return (
    <>
      <SchemaForm schema={schema} value={value} onChange={setValue} {...extra} />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </>
  );
}

async function mount(schema: JsonSchemaSubset, server: FakeServer, options: { initial?: Record<string, unknown>; extra?: Partial<React.ComponentProps<typeof SchemaForm>> } = {}) {
  const fake = fakeConsole('t', { server });
  unmount = await mountExtension(defineExtension(() => <Host schema={schema} initial={options.initial} extra={options.extra} />), fake.context);
  await act(async () => {});
  requests = fake.state.requests.map(r => r.path);
  return fake;
}

const value = () => JSON.parse(screen.getByTestId('value').textContent ?? '{}');
const object = (properties: Record<string, JsonSchemaSubset>): JsonSchemaSubset => ({ type: 'object', properties });
const items = (...values: string[]) => json({ items: values.map(v => ({ value: v, label: v.toUpperCase() })), total: values.length });

describe('SchemaForm: properties with choices', () => {
  it('draws a property with choices as a select fed by the provider, and stores the pick', async () => {
    await mount(object({ event: { type: 'string', title: 'Event', choices: { provider: 'event-types' } } }), () => items('a.created', 'a.deleted'));
    expect(requests).toEqual(['/api/v1/qcli/choices/event-types']);
    await chooseOption('Event', 'A.DELETED');
    expect(value()).toEqual({ event: 'a.deleted' });
  });

  it('passes the provider params and the sibling values named by paramsFrom; a template or empty sibling is left out', async () => {
    const schema = object({
      project: { type: 'string', title: 'Project' },
      status: { type: 'string', title: 'Status', choices: { provider: 'tasks.statuses', params: { open: true }, paramsFrom: { project: 'project' } } },
    });
    await mount(schema, () => items('todo'), { initial: { project: 'AA' } });
    expect(requests).toEqual(['/api/v1/qcli/choices/tasks.statuses?open=true&project=AA']);
    cleanup(); unmount?.();
    await mount(schema, () => items('todo'), { initial: { project: '{{ trigger.data.project }}' } });
    expect(requests).toEqual(['/api/v1/qcli/choices/tasks.statuses?open=true']);
    cleanup(); unmount?.();
    await mount(schema, () => items('todo'));
    expect(requests).toEqual(['/api/v1/qcli/choices/tasks.statuses?open=true']);
  });

  it('asks again when the sibling changes', async () => {
    const schema = object({ project: { type: 'string', title: 'Project' }, status: { type: 'string', title: 'Status', choices: { provider: 'tasks.statuses', paramsFrom: { project: 'project' } } } });
    const fake = await mount(schema, () => items('todo'), { initial: { project: 'AA' } });
    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'BB' } });
    await act(async () => {});
    expect(fake.state.requests.map(r => r.path)).toContain('/api/v1/qcli/choices/tasks.statuses?project=BB');
  });

  it('accepts typed text (a template) even when allowCustom is not set', async () => {
    await mount(object({ flow: { type: 'string', title: 'Flow', choices: { provider: 'flows' } } }), () => items('one'));
    fireEvent.click(screen.getByRole('combobox', { name: 'Flow' }));
    await act(async () => {});
    fireEvent.change(screen.getByRole('combobox', { name: /Search/ }), { target: { value: '{{ trigger.data.flow }}' } });
    fireEvent.click(screen.getByText(/Add/));
    expect(value()).toEqual({ flow: '{{ trigger.data.flow }}' });
  });

  it('an array with choices on its items (or on the property) is a multi-select', async () => {
    await mount(object({
      users: { type: 'array', title: 'Users', items: { type: 'string', choices: { provider: 'users' } } },
      groups: { type: 'array', title: 'Groups', items: { type: 'string' }, choices: { provider: 'groups' } },
    }), path => (path.includes('/users') ? items('u1', 'u2') : items('g1', 'g2')));
    await chooseOptions('Users', ['U1', 'U2']);
    await chooseOptions('Groups', ['G2']);
    expect(value()).toEqual({ users: ['u1', 'u2'], groups: ['g2'] });
  });

  it('is a plain text input, without an error, when the provider answers nothing', async () => {
    await mount(object({ secret: { type: 'string', title: 'Secret', choices: { provider: 'secrets' } } }), () => json({ items: [], total: 0 }));
    const input = screen.getByLabelText('Secret') as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    fireEvent.change(input, { target: { value: 'typed' } });
    expect(value()).toEqual({ secret: 'typed' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('choices win over a registered format loader; a format alone still uses the loader', async () => {
    const off = registerSchemaChoices('thing', async () => [{ value: 'from-loader', label: 'Loader' }]);
    try {
      await mount(object({ both: { type: 'string', title: 'Both', format: 'thing', choices: { provider: 'p' } } }), () => items('from-server'));
      await chooseOption('Both', 'FROM-SERVER');
      expect(value()).toEqual({ both: 'from-server' });
      cleanup(); unmount?.();
      await mount(object({ old: { type: 'string', title: 'Old', format: 'thing' } }), () => json({ error: 'no' }, 404));
      expect(requests).toEqual([]);
      await chooseOption('Old', 'Loader');
      expect(value()).toEqual({ old: 'from-loader' });
    } finally { off(); }
  });

  it('a server that sends no choices and has neither route renders every form as before', async () => {
    const fake = await mount(object({ name: { type: 'string', title: 'Name' }, tags: { type: 'array', title: 'Tags', items: { type: 'string' } }, mode: { type: 'string', enum: ['a', 'b'], title: 'Mode' } }), () => json({ error: 'no route' }, 404));
    expect((screen.getByLabelText('Name') as HTMLInputElement).tagName).toBe('INPUT');
    expect(screen.getByRole('button', { name: 'Add tags' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Mode' })).toBeTruthy();
    expect(fake.state.requests).toEqual([]);
  });
});

describe('SchemaForm: the Secrets group of the variables menu', () => {
  const schema = object({ body: { type: 'string', title: 'Body' } });
  const server: FakeServer = path => (path.startsWith('/api/v1/qcli/choices/secrets') ? items('db-password', 'api-key') : json({}, 404));
  const variables = [{ path: 'trigger.data', label: 'Trigger' }, { path: 'secrets.name', label: 'Secret name' }];

  it('lists the saved secrets when the step allows secrets, and inserts {{ secrets.<name> }}', async () => {
    await mount(schema, server, { extra: { variables, secrets: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Variables: body' }));
    const entries = screen.getAllByRole('menuitem').map(e => e.textContent ?? '');
    expect(entries.some(e => e.includes('db-password'))).toBe(true);
    // The literal placeholder stays last
    expect(entries[entries.length - 1]).toContain('secrets.name');
    fireEvent.click(screen.getAllByRole('menuitem').find(e => (e.textContent ?? '').includes('db-password'))!);
    expect(value()).toEqual({ body: '{{ secrets.db-password }}' });
  });

  it('asks for no secrets when the step does not allow them', async () => {
    await mount(schema, server, { extra: { variables: [{ path: 'trigger.data' }] } });
    expect(requests).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Variables: body' }));
    expect(screen.getAllByRole('menuitem').map(e => e.textContent).join()).not.toContain('db-password');
  });

  it('an expression field inserts the bare path', async () => {
    await mount(object({ when: { type: 'string', title: 'When', format: 'expression' } }), server, { extra: { variables, secrets: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Variables: when' }));
    fireEvent.click(screen.getAllByRole('menuitem').find(e => (e.textContent ?? '').includes('api-key'))!);
    expect(value()).toEqual({ when: 'secrets.api-key' });
  });
});

describe('SchemaForm: the event-type field', () => {
  const schema = object({ event: { type: 'string', format: 'event-type', title: 'Event' } });
  const CATALOG = { items: [{ type: 'store:order.created', group: 'Store' }], total: 1 };

  it('asks the event-types provider (server search) instead of the first 100 of the catalog', async () => {
    const fake = await mount(schema, path => (path.startsWith('/api/v1/qcli/choices/event-types') ? items('a:one', 'a:two') : json(CATALOG)));
    expect(requests).toEqual(['/api/v1/qcli/choices/event-types']);
    await chooseOption('Event', 'A:TWO');
    expect(value()).toEqual({ event: 'a:two' });
    expect(fake.state.requests.some(r => r.path.includes('/events/catalog'))).toBe(false);
  });

  it('falls back to the catalog when the provider route is missing', async () => {
    await mount(schema, path => (path.includes('/events/catalog') ? json(CATALOG) : json({ error: 'no' }, 404)));
    expect(requests.some(r => r.startsWith('/api/v1/qcli/events/catalog'))).toBe(true);
    await chooseOption('Event', 'store:order.created');
    expect(value()).toEqual({ event: 'store:order.created' });
  });
});
