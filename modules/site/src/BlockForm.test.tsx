// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { fakeConsole, mountExtension, chooseOption } from '@qodalis/console-kit/testing';
import { defineExtension, type ConsoleExtension } from '@qodalis/console-kit';
import { catalog, type BlockDefinition, type Field } from '@qodalis/site-engine';
import type { BlockNode } from './api';
import AdvancedTab from './editor/AdvancedTab';
import BlockForm, { type BlockFormProps } from './editor/BlockForm';

vi.mock('./pickers/MediaPicker', () => ({
  default: (p: { id?: string; label: string; value: string | null; onChange: (v: string | null) => void; disabled?: boolean }) => (
    <input id={p.id} aria-label={`picker ${p.label}`} value={p.value ?? ''} disabled={p.disabled} onChange={e => p.onChange(e.target.value || null)} />
  ),
}));
vi.mock('./pickers/FormPicker', () => ({
  default: (p: { id?: string; label: string; value: string | null; onChange: (v: string | null) => void }) => (
    <input id={p.id} aria-label={`picker ${p.label}`} value={p.value ?? ''} onChange={e => p.onChange(e.target.value || null)} />
  ),
}));
vi.mock('./pickers/LinkPicker', () => ({
  default: (p: { id?: string; label: string; value: unknown; onChange: (v: unknown) => void }) => (
    <div>
      <button id={p.id} type="button" onClick={() => p.onChange({ type: 'url', url: '/x' })}>{`set ${p.label}`}</button>
      <button type="button" onClick={() => p.onChange(null)}>{`clear ${p.label}`}</button>
      <span>{JSON.stringify(p.value)}</span>
    </div>
  ),
}));

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
});

interface Harness {
  changes: Array<Record<string, unknown>>;
  hide: string[][];
  settings: () => Record<string, unknown>;
}

/** Mounts BlockForm inside a tiny extension (the kit's hooks need the extension context); the form's state lives in the host so typing works. */
async function mountForm(fields: Field[], settings: Record<string, unknown> = {}, props: Partial<BlockFormProps> = {}, type = 'probe', tab: 'content' | 'advanced' = 'content'): Promise<Harness> {
  const harness: Harness = { changes: [], hide: [], settings: () => ({}) };
  const definition: BlockDefinition = { type, title: 'Probe', category: 'content', fields };
  function Host() {
    const [block, setBlock] = useState<BlockNode>({ id: 'b1', type, settings });
    harness.settings = () => block.settings;
    const onChange = (patch: Record<string, unknown>) => {
      harness.changes.push(patch);
      setBlock(b => {
        const next = { ...b.settings, ...patch };
        for (const k of Object.keys(patch)) if (patch[k] === undefined) delete next[k];
        return { ...b, settings: next };
      });
    };
    if (tab === 'advanced') {
      return (
        <AdvancedTab
          siteId="s1"
          block={block}
          definition={definition}
          onChange={onChange}
          onHideOnChange={h => {
            harness.hide.push(h);
            setBlock(b => ({ ...b, hideOn: h }));
          }}
          {...props}
        />
      );
    }
    return <BlockForm siteId="s1" block={block} definition={definition} onChange={onChange} {...props} />;
  }
  const fake = fakeConsole('site', { server: () => new Response('{}'), permissions: ['*'] });
  unmount = await mountExtension(defineExtension(Host) as ConsoleExtension, fake.context);
  return harness;
}

const str = (name: string, extra: Partial<Field> = {}): Field => ({ name, label: name, type: 'string', ...extra });
const input = (name: string | RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const type = (name: string | RegExp, value: string) => fireEvent.change(input(name), { target: { value } });

describe('string', () => {
  it('shows the label, a * when required and a counter in code points', async () => {
    await mountForm([str('title', { required: true, maxLength: 10 })], { title: 'a😀' });
    expect(screen.getByText('title')).toBeTruthy();
    expect(screen.getByText('2 / 10')).toBeTruthy();
    expect(input(/^title/).getAttribute('aria-required')).toBe('true');
  });

  it('emits the typed value, removes the key when emptied, and says when too long', async () => {
    const h = await mountForm([str('title', { maxLength: 3 })]);
    type('title', 'abcd');
    expect(h.changes.at(-1)).toEqual({ title: 'abcd' });
    expect((await screen.findByRole('alert')).textContent).toBe('At most 3 characters.');
    expect(input('title').getAttribute('aria-invalid')).toBe('true');
    expect(input('title').getAttribute('aria-describedby')).toContain(screen.getByRole('alert').id);
    type('title', '');
    expect(h.changes.at(-1)).toEqual({ title: undefined });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a required error only after leaving the field', async () => {
    await mountForm([str('title', { required: true })]);
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.blur(input(/^title/));
    expect((await screen.findByRole('alert')).textContent).toBe('This field is required.');
  });

  it('validates an anchor locally and with a hint', async () => {
    await mountForm([{ name: 'anchor', label: 'Anchor', type: 'anchor' } as unknown as Field], {}, {}, 'probe', 'advanced');
    expect(screen.getByText(/used as #link target/)).toBeTruthy();
    type('Anchor', 'Not Valid');
    expect((await screen.findByRole('alert')).textContent).toContain('lowercase letters');
    type('Anchor', 'ok-1');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('renders a plain text input for an unknown field type', async () => {
    const h = await mountForm([{ name: 'weird', label: 'Weird', type: 'hologram' } as unknown as Field]);
    type('Weird', 'x');
    expect(h.changes.at(-1)).toEqual({ weird: 'x' });
  });
});

describe('text and markdown', () => {
  it('uses a 3-row textarea for text', async () => {
    const h = await mountForm([{ name: 'body', label: 'Body', type: 'text' }]);
    expect(input('Body').tagName).toBe('TEXTAREA');
    expect(input('Body').rows).toBe(3);
    expect(screen.getByText('0 / 2000')).toBeTruthy();
    type('Body', 'hi');
    expect(h.changes.at(-1)).toEqual({ body: 'hi' });
  });

  it('uses a monospace 8-row textarea with a hint for markdown', async () => {
    await mountForm([{ name: 'md', label: 'Md', type: 'markdown' }]);
    expect(input('Md').rows).toBe(8);
    expect(input('Md').className).toContain('font-mono');
    expect(screen.getByText(/Markdown: \*\*bold\*\*/)).toBeTruthy();
    expect(screen.getByText('0 / 20000')).toBeTruthy();
  });
});

describe('number', () => {
  const field: Field = { name: 'n', label: 'N', type: 'number', min: 1, max: 5 };

  it('emits numbers, removes the key when emptied and never emits NaN', async () => {
    const h = await mountForm([field], { n: 3 });
    expect(input('N').value).toBe('3');
    type('N', '4');
    expect(h.changes.at(-1)).toEqual({ n: 4 });
    type('N', '');
    expect(h.changes.at(-1)).toEqual({ n: undefined });
    for (const c of h.changes) expect(Number.isNaN(c.n)).toBe(false);
  });

  it('shows an out of range value as an error', async () => {
    await mountForm([field], { n: 9 });
    expect(screen.getByRole('alert').textContent).toBe('At most 5.');
  });
});

describe('boolean', () => {
  it('is a switch with the label', async () => {
    const h = await mountForm([{ name: 'on', label: 'Enabled', type: 'boolean', default: false }]);
    const sw = screen.getByRole('switch', { name: 'Enabled' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    expect(h.changes.at(-1)).toEqual({ on: true });
    expect(screen.getByRole('switch', { name: 'Enabled' }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('select', () => {
  const options = [{ value: 'a', label: 'Alpha' }, { value: '2', label: 'Two' }];

  it('shows the default and emits string values', async () => {
    const h = await mountForm([{ name: 's', label: 'Pick', type: 'select', options, default: 'a' }]);
    expect(screen.getByRole('combobox', { name: 'Pick' }).textContent).toContain('Alpha');
    await chooseOption('Pick', 'Two');
    expect(h.changes.at(-1)).toEqual({ s: '2' });
  });

  it('offers None for an optional select and removes the key', async () => {
    const h = await mountForm([{ name: 's', label: 'Pick', type: 'select', options }], { s: 'a' });
    await chooseOption('Pick', 'None');
    expect(h.changes.at(-1)).toEqual({ s: undefined });
  });

  it('has no None for a select with a default', async () => {
    await mountForm([{ name: 's', label: 'Pick', type: 'select', options, default: 'a' }]);
    fireEvent.click(screen.getByRole('combobox', { name: 'Pick' }));
    expect(screen.queryByRole('option', { name: 'None' })).toBeNull();
  });
});

describe('pickers', () => {
  it('wires media, form and link', async () => {
    const h = await mountForm([
      { name: 'image', label: 'Image', type: 'media' },
      { name: 'contact', label: 'Contact', type: 'form' },
      { name: 'cta', label: 'Cta', type: 'link' },
    ]);
    fireEvent.change(screen.getByLabelText('picker Image'), { target: { value: 'm1' } });
    expect(h.changes.at(-1)).toEqual({ image: 'm1' });
    fireEvent.change(screen.getByLabelText('picker Image'), { target: { value: '' } });
    expect(h.changes.at(-1)).toEqual({ image: undefined });
    fireEvent.change(screen.getByLabelText('picker Contact'), { target: { value: 'f1' } });
    expect(h.changes.at(-1)).toEqual({ contact: 'f1' });
    fireEvent.click(screen.getByText('set Cta'));
    expect(h.changes.at(-1)).toEqual({ cta: { type: 'url', url: '/x' } });
    fireEvent.click(screen.getByText('clear Cta'));
    expect(h.changes.at(-1)).toEqual({ cta: undefined });
  });
});

describe('list', () => {
  const list: Field = {
    name: 'items',
    label: 'Items',
    type: 'list',
    maxItems: 3,
    itemLabel: 'title',
    itemFields: [{ name: 'title', label: 'Title', type: 'string', required: true }, { name: 'kind', label: 'Kind', type: 'select', required: true, options: [{ value: 'x', label: 'Ex' }] }],
  };
  const rows = [{ title: 'One', kind: 'x' }, { title: 'Two', kind: 'x' }];

  it('shows an empty state and adds a row with defaults', async () => {
    const h = await mountForm([list]);
    expect(screen.getByText('No items yet. Add the first one.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add item to Items' }));
    expect(h.changes.at(-1)).toEqual({ items: [{ kind: 'x' }] });
    expect(screen.getByText('Item 1')).toBeTruthy();
    expect(screen.getByText('1 / 3')).toBeTruthy();
  });

  it('titles rows by the itemLabel field and edits a row', async () => {
    const h = await mountForm([list], { items: rows });
    expect(screen.getByRole('button', { name: 'Hide One' })).toBeTruthy();
    const titles = screen.getAllByLabelText(/^Title/) as HTMLInputElement[];
    fireEvent.change(titles[1], { target: { value: 'Second' } });
    expect(h.changes.at(-1)).toEqual({ items: [rows[0], { title: 'Second', kind: 'x' }] });
    expect(screen.getByRole('button', { name: 'Hide Second' })).toBeTruthy();
  });

  it('moves, duplicates and removes rows', async () => {
    const h = await mountForm([list], { items: rows });
    fireEvent.click(screen.getByRole('button', { name: 'Move One down' }));
    expect((h.settings().items as Array<{ title: string }>).map(r => r.title)).toEqual(['Two', 'One']);
    expect((screen.getByRole('button', { name: 'Move Two up' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Two' }));
    expect((h.settings().items as Array<{ title: string }>).map(r => r.title)).toEqual(['Two', 'Two', 'One']);
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove Two' })[0]);
    expect((h.settings().items as Array<{ title: string }>).map(r => r.title)).toEqual(['Two', 'One']);
  });

  it('keeps a collapsed row collapsed when rows move', async () => {
    await mountForm([list], { items: [...rows, { title: 'Three', kind: 'x' }] });
    // three rows start collapsed
    expect(screen.queryAllByLabelText(/^Title/)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Show Two' }));
    expect(screen.getAllByLabelText(/^Title/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Move Two up' }));
    expect((screen.getByLabelText(/^Title/) as HTMLInputElement).value).toBe('Two');
  });

  it('stops adding at maxItems', async () => {
    await mountForm([list], { items: [rows[0], rows[1], rows[0]] });
    expect((screen.getByRole('button', { name: 'Add item to Items' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getAllByRole('button', { name: 'Duplicate One' })[0] as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('3 / 3')).toBeTruthy();
  });

  it('shows the errors of a row under its field and marks the row', async () => {
    await mountForm([list], { items: rows }, { errors: new Map([['items[1].title', 'Too plain']]) });
    expect(screen.getByRole('alert').textContent).toBe('Too plain');
    expect(screen.getByText('Has errors')).toBeTruthy();
  });

  it('is read-only when disabled', async () => {
    await mountForm([list], { items: rows }, { disabled: true });
    expect(screen.queryByRole('button', { name: /Add item/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
    expect((screen.getAllByLabelText(/^Title/)[0] as HTMLInputElement).disabled).toBe(true);
  });
});

describe('errors, disabled and visibility', () => {
  it('shows an error by path under its control', async () => {
    await mountForm([str('title'), str('other')], {}, { errors: new Map([['title', 'Taken']]) });
    expect(within(input('title').parentElement!.parentElement!).getByRole('alert').textContent).toBe('Taken');
    expect(input('other').getAttribute('aria-invalid')).toBeNull();
  });

  it('disables every control', async () => {
    await mountForm([str('title'), { name: 'on', label: 'On', type: 'boolean' }], {}, { disabled: true });
    expect(input('title').disabled).toBe(true);
    expect((screen.getByRole('switch', { name: 'On' }) as HTMLButtonElement).disabled).toBe(true);
    // the visibility checkboxes are in the Advanced tab
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('disables the visibility checkboxes of the Advanced tab', async () => {
    await mountForm([], {}, { disabled: true }, 'probe', 'advanced');
    for (const box of screen.getAllByRole('checkbox')) expect((box as HTMLInputElement).disabled || box.getAttribute('aria-disabled') === 'true').toBe(true);
  });

  it('toggles hide-on devices', async () => {
    const h = await mountForm([], {}, {}, 'probe', 'advanced');
    expect(screen.getByRole('heading', { name: 'Probe' })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mobile' }));
    expect(h.hide.at(-1)).toEqual(['mobile']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Desktop' }));
    expect(h.hide.at(-1)).toEqual(['mobile', 'desktop']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mobile' }));
    expect(h.hide.at(-1)).toEqual(['desktop']);
  });
});

describe('the whole catalogue', () => {
  for (const definition of catalog.blocks) {
    it(`renders ${definition.type} with every field labelled`, async () => {
      const block: BlockNode = { id: 'b', type: definition.type, settings: {} };
      const fake = fakeConsole('site', { server: () => new Response('{}'), permissions: ['*'] });
      unmount = await mountExtension(
        defineExtension(() => <BlockForm siteId="s1" block={block} definition={definition} onChange={() => {}} />) as ConsoleExtension,
        fake.context,
      );
      expect(screen.getByRole('heading', { level: 2 }).textContent).toBeTruthy();
      for (const field of definition.fields) {
        // a deprecated field is kept for old documents and not offered
        if (field.deprecated) {
          expect(screen.queryByText(new RegExp(`^${field.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))).toBeNull();
          continue;
        }
        // the anchor is in the Advanced tab
        if (field.type === 'anchor') expect(screen.queryByLabelText(new RegExp(`^${field.label}`))).toBeNull();
        else if (field.type === 'list') expect(screen.getByRole('group', { name: new RegExp(field.label.replace(/[()]/g, '.')) })).toBeTruthy();
        else if (field.type === 'boolean') expect(screen.getAllByRole('switch').length).toBeGreaterThan(0);
        else expect(screen.getAllByText(new RegExp(`^${field.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)).length).toBeGreaterThan(0);
      }
      // every control has an accessible name
      for (const el of document.querySelectorAll('input, textarea, button[role="switch"], button[role="combobox"]')) {
        const named = (el as HTMLElement).getAttribute('aria-label') || (el as HTMLElement).getAttribute('aria-labelledby') || (el as HTMLInputElement).labels?.length;
        expect(named, definition.type).toBeTruthy();
      }
    });
  }
});
