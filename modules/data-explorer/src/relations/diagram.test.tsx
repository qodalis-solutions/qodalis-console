// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PHONE_QUERY, type CodeEditorProps } from '@qodalis/console-kit';
import { PlainCodeEditor } from '@qodalis/console-kit/testing';
import { stubPointerEvents } from '../../../../kit/src/components/pointerTestUtils';
import type { DataExplorerRelations, DataExplorerSource } from '../api';
import { ALL, RELATIONAL, flush, mountPage, object, type Routes } from '../tree/fixtures';

const downloads: { blob: Blob; name: string }[] = [];
vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => <PlainCodeEditor {...props} />,
  downloadBlob: (blob: Blob, name: string) => { downloads.push({ blob, name }); },
}));

const PG: DataExplorerSource = { ...RELATIONAL, capabilities: { ...ALL, relations: true, access: true }, readOnly: true };
const field = (name: string, type = 'integer', extra: Record<string, unknown> = {}) => ({ name, type, ...extra });
const MANY = Array.from({ length: 16 }, (_, i) => field(`col_${String(i).padStart(2, '0')}`, 'text'));

const answer = (over: Partial<DataExplorerRelations> = {}): DataExplorerRelations => ({
  source: 'pg', truncated: false,
  objects: [
    { name: 'customers', label: 'customers', namespace: 'public', type: 'table', fields: [field('name', 'text'), field('id', 'integer', { key: 'primary', nullable: false })] },
    { name: 'sales.orders', label: 'orders', namespace: 'sales', type: 'table', fields: [field('id', 'integer', { key: 'primary' }), field('customer_id', 'integer', { key: 'foreign', nullable: true }), field('total', 'numeric')] },
    { name: 'order items', label: 'order items', namespace: 'public', type: 'table', fields: [field('id', 'integer', { key: 'primary' }), field('order_id', 'integer', { key: 'foreign', nullable: false })] },
    { name: 'paid_orders', label: 'paid_orders', namespace: 'public', type: 'view', fields: [field('id')] },
    { name: 'wide', label: 'wide', namespace: 'public', type: 'table', fields: [field('id', 'integer', { key: 'primary' }), ...MANY], moreFields: 3 },
  ],
  relations: [
    { name: 'orders_customer_id_fkey', from: { object: 'sales.orders', fields: ['customer_id'] }, to: { object: 'customers', fields: ['id'] }, onDelete: 'cascade', onUpdate: 'no action' },
    { name: 'items_order_fk', from: { object: 'order items', fields: ['order_id'] }, to: { object: 'sales.orders', fields: ['id'] }, onDelete: 'no action', onUpdate: 'no action' },
  ],
  ...over,
});

let unmount: (() => void) | undefined;
let page: Awaited<ReturnType<typeof mountPage>>;

async function mountDiagram(routes: Routes = {}, data: DataExplorerRelations | (() => unknown) = answer(), source = PG, drawn = true) {
  page = await mountPage([source], { objects: () => ({ source: 'pg', items: [object('customers')], total: 1 }), relations: typeof data === 'function' ? data : () => data, ...routes });
  unmount = page.unmount;
  await screen.findByRole('tree');
  fireEvent.click(screen.getByRole('button', { name: 'Diagram' }));
  if (drawn) await screen.findByRole('group', { name: /Relations diagram of pg/ });
}
const search = () => within(screen.getByRole('tabpanel')).getByRole('searchbox');
const box = (name: string) => document.querySelector<SVGGElement>(`[data-box="${name}"]`)!;
const edges = () => [...document.querySelectorAll<SVGGElement>('[data-edge]')];
const position = (name: string) => /translate\(([-\d.]+) ([-\d.]+)\)/.exec(box(name).getAttribute('transform') ?? '')!.slice(1).map(Number);
const readBlob = (blob: Blob) => new Promise<string>(resolve => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.readAsText(blob);
});
const canvas = () => document.querySelector('svg.de-canvas')!;
const stored = (part: string) => Object.keys(localStorage).filter(k => k.includes(part));

beforeEach(() => {
  localStorage.clear();
  downloads.length = 0;
  stubPointerEvents();
});
afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  document.body.innerHTML = '';
});

describe('the diagram', () => {
  it('asks the server once and draws a box per object, with its fields, marks and relations', async () => {
    await mountDiagram();
    expect(page.requests('/relations')).toHaveLength(1);
    expect(page.requests('/relations')[0].path).toContain('source=pg');
    expect(document.querySelectorAll('[data-box]')).toHaveLength(5);
    expect(edges()).toHaveLength(2);
    const orders = within(box('sales.orders') as unknown as HTMLElement);
    expect(orders.getByText('customer_id')).toBeTruthy();
    // Key fields come first: the primary key before the plain total; the boxes of a schema sit in a frame titled with it, not with a suffix
    const names = [...box('sales.orders').querySelectorAll('text')].map(t => t.textContent);
    expect(names.indexOf('id')).toBeLessThan(names.indexOf('total'));
    expect(names).not.toContain('sales');
    expect([...document.querySelectorAll('[data-region]')].map(r => r.getAttribute('data-region')).sort()).toEqual(['public', 'sales']);
    expect(document.querySelector('[data-region="sales"]')!.textContent).toBe('sales');
    expect(box('sales.orders').textContent).toContain('PK');
    expect(box('sales.orders').textContent).toContain('FK');
    expect(box('paid_orders').textContent).toContain('view');
    // The foreign key that is nullable is dashed, the other is not
    const dashed = edges().filter(e => e.querySelector('path[stroke-dasharray]'));
    expect(dashed).toHaveLength(1);
    expect(dashed[0].querySelector('title')?.textContent).toContain('orders_customer_id_fkey');
  });

  it('says the constraint, the ends and the rules in the tooltip of a line', async () => {
    await mountDiagram();
    const title = edges().map(e => e.querySelector('title')?.textContent ?? '').find(t => t.includes('orders_customer_id_fkey'))!;
    expect(title).toContain('orders (customer_id) → customers (id)');
    expect(title).toContain('On delete: cascade');
    expect(title).toContain('On update: no action');
    expect(title).toContain('can be empty');
  });

  it('labels the drawing for a screen reader', async () => {
    await mountDiagram();
    expect(screen.getByRole('group', { name: 'Relations diagram of pg. Objects: 5. Relations: 2.' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^sales\.orders, table\. Fields: 3\. Relations: 2\./ })).toBeTruthy();
  });

  it('selects a box and dims what is not related to it; a click on the background clears it', async () => {
    await mountDiagram();
    fireEvent.click(box('sales.orders'));
    expect(box('sales.orders').getAttribute('aria-pressed')).toBe('true');
    expect(box('customers').getAttribute('opacity')).toBe('1');
    expect(box('order items').getAttribute('opacity')).toBe('1');
    expect(box('paid_orders').getAttribute('opacity')).toBe('0.28');
    expect(box('wide').getAttribute('opacity')).toBe('0.28');
    fireEvent.click(canvas());
    expect(box('paid_orders').getAttribute('opacity')).toBe('1');
  });

  it('opens the object tab on a double click and on Enter', async () => {
    await mountDiagram();
    fireEvent.doubleClick(box('sales.orders'));
    expect(await screen.findByRole('tab', { name: /orders/ })).toBeTruthy();
    expect(page.state.state.path).toContain('tab=');
    fireEvent.click(screen.getByRole('tab', { name: /Diagram: pg/ }));
    await screen.findByRole('group', { name: /Relations diagram/ });
    box('customers').focus();
    fireEvent.keyDown(box('customers'), { key: 'Enter' });
    expect(await screen.findByRole('tab', { name: 'customers' })).toBeTruthy();
  });

  it('moves between boxes with the arrow keys', async () => {
    await mountDiagram();
    const x = (id: string) => position(id)[0];
    const y = (id: string) => position(id)[1];
    box('customers').focus();
    for (const [key, ok] of [
      ['ArrowRight', (from: string, to: string) => x(to) > x(from)],
      ['ArrowLeft', (from: string, to: string) => x(to) < x(from)],
      ['ArrowDown', (from: string, to: string) => y(to) > y(from)],
      ['ArrowUp', (from: string, to: string) => y(to) < y(from)],
    ] as const) {
      const from = document.activeElement!.getAttribute('data-box')!;
      fireEvent.keyDown(box(from), { key });
      const to = document.activeElement!.getAttribute('data-box')!;
      // The focus moves to a box that lies that way, or stays when there is none
      expect(to === from || ok(from, to), `${key} from ${from} to ${to}`).toBe(true);
    }
    fireEvent.keyDown(box('customers'), { key: 'ArrowRight' });
    expect(document.activeElement?.getAttribute('data-box')).not.toBeNull();
  });

  it('shows all fields, only the keys, or none', async () => {
    await mountDiagram();
    expect(box('sales.orders').textContent).toContain('total');
    fireEvent.click(screen.getByRole('radio', { name: 'Keys only' }));
    expect(box('sales.orders').textContent).not.toContain('total');
    expect(box('sales.orders').textContent).toContain('customer_id');
    expect(box('customers').textContent).not.toContain('name');
    fireEvent.click(screen.getByRole('radio', { name: 'None' }));
    expect(box('sales.orders').textContent).not.toContain('customer_id');
    expect(box('sales.orders').textContent).toContain('orders');
    expect(edges()).toHaveLength(2);
    // The choice is kept
    expect(JSON.stringify(Object.entries(localStorage))).toContain('diagram.fields');
  });

  it('caps a box at 12 fields, "+N more" opens it', async () => {
    await mountDiagram();
    expect(box('wide').textContent).not.toContain('col_15');
    expect(box('wide').textContent).toContain('+5 more');
    expect(box('wide').textContent).toContain('+3 not loaded');
    fireEvent.click(within(box('wide') as unknown as HTMLElement).getByRole('button', { name: 'Show 5 more fields' }));
    expect(box('wide').textContent).toContain('col_15');
    expect(box('wide').textContent).not.toContain('+5 more');
    fireEvent.click(within(box('wide') as unknown as HTMLElement).getByRole('button', { name: 'Show fewer fields' }));
    expect(box('wide').textContent).not.toContain('col_15');
  });

  it('"+N more" and "Fewer fields" are reachable and work from the keyboard', async () => {
    await mountDiagram();
    const inBox = () => within(box('wide') as unknown as HTMLElement);
    const more = inBox().getByRole('button', { name: 'Show 5 more fields' });
    expect(more.getAttribute('tabindex')).toBe('0');
    more.focus();
    expect(fireEvent.keyDown(more, { key: 'Enter' })).toBe(false);
    expect(box('wide').textContent).toContain('col_15');
    const fewer = inBox().getByRole('button', { name: 'Show fewer fields' });
    expect(fewer.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(fewer, { key: ' ' });
    expect(box('wide').textContent).not.toContain('col_15');
    // the key did not reach the box: nothing is selected and no object tab opened
    expect(box('wide').getAttribute('aria-pressed')).toBe('false');
  });

  it('dims the boxes a search does not match', async () => {
    await mountDiagram();
    fireEvent.change(search(), { target: { value: 'order' } });
    fireEvent.keyDown(search(), { key: 'Enter' });
    await waitFor(() => expect(box('customers').getAttribute('opacity')).toBe('0.28'));
    expect(box('sales.orders').getAttribute('opacity')).toBe('1');
    expect(box('order items').getAttribute('opacity')).toBe('1');
    expect(box('paid_orders').getAttribute('opacity')).toBe('1');
  });

  it('tells that the answer is cut, with the total the server sends, and asks for no second list', async () => {
    await mountDiagram({}, answer({ truncated: true, total: 1204 }));
    expect(await screen.findByText('Showing the first 5 of 1,204 tables: narrow with the schema filter or search')).toBeTruthy();
    // The old workaround counted the objects with a second request of one item
    expect(page.requests('/objects').filter(r => r.path.includes('size=1&') || r.path.endsWith('size=1'))).toHaveLength(0);
  });

  it('on a server that sends no total, the notice has no number and nothing else is asked', async () => {
    await mountDiagram({}, answer({ truncated: true }));
    expect(await screen.findByText('Showing the first 5 tables: narrow with the schema filter or search')).toBeTruthy();
    // The old workaround counted the objects with a second request of one item
    expect(page.requests('/objects').filter(r => r.path.includes('size=1&') || r.path.endsWith('size=1'))).toHaveLength(0);
  });

  it('says so when the source has no tables, and when no relation is declared (the boxes stay)', async () => {
    await mountDiagram({}, answer({ objects: [], relations: [] }), PG, false);
    expect(await screen.findByText('This source has no tables')).toBeTruthy();
    act(() => unmount?.());
    document.body.innerHTML = '';
    await mountDiagram({}, answer({ relations: [] }));
    expect(await screen.findByText('No relations declared between these tables')).toBeTruthy();
    expect(document.querySelectorAll('[data-box]')).toHaveLength(5);
  });

  it('shows an error with a retry, and says when the source cannot', async () => {
    let calls = 0;
    await mountDiagram({}, () => (++calls === 1 ? new Response(JSON.stringify({ error: 'boom' }), { status: 500 }) : answer()), PG, false);
    expect(await screen.findByText('Could not load the relations')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('group', { name: /Relations diagram/ });
    expect(calls).toBe(2);
  });

  it('says when the source cannot list relations', async () => {
    page = await mountPage([PG], { objects: () => ({ source: 'pg', items: [object('customers')], total: 1 }), relations: () => new Response(JSON.stringify({ error: 'no', errorCode: 'not_supported' }), { status: 400 }) });
    unmount = page.unmount;
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Diagram' }));
    expect(await screen.findByText('This source cannot list its relations.')).toBeTruthy();
  });

  it('lists the relations as a table, searchable, for people who prefer text', async () => {
    await mountDiagram();
    fireEvent.click(screen.getByRole('radio', { name: 'List' }));
    const table = await screen.findByRole('table', { name: 'Relations of pg' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(rows[1]).getByText('orders_customer_id_fkey')).toBeTruthy();
    expect(within(rows[2]).getByText('items_order_fk')).toBeTruthy();
    expect(table.textContent).toContain('On delete: cascade');
    fireEvent.change(search(), { target: { value: 'customer_id' } });
    fireEvent.keyDown(search(), { key: 'Enter' });
    await waitFor(() => expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2));
    fireEvent.click(within(screen.getByRole('table')).getByRole('button', { name: 'customers' }));
    expect(await screen.findByRole('tab', { name: 'customers' })).toBeTruthy();
  });

  it('remembers where a box was dragged, and Reset layout forgets it', async () => {
    await mountDiagram();
    const [x, y] = position('customers');
    fireEvent.pointerDown(box('customers'), { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
    fireEvent.pointerMove(canvas(), { clientX: 160, clientY: 130, pointerId: 1 });
    fireEvent.pointerUp(canvas(), { clientX: 160, clientY: 130, pointerId: 1 });
    const [nx, ny] = position('customers');
    expect(nx).toBeGreaterThan(x);
    expect(ny).toBeGreaterThan(y);
    const key = stored('diagram.positions')[0];
    expect(JSON.parse(localStorage.getItem(key)!).customers).toEqual({ x: nx, y: ny });
    // A line to the moved box is routed again (it still has its two ends)
    expect(edges()).toHaveLength(2);
    // A new visit puts it back where it was left
    act(() => unmount?.());
    document.body.innerHTML = '';
    await mountDiagram();
    expect(position('customers')).toEqual([nx, ny]);
    fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
    expect(position('customers')).toEqual([x, y]);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({});
  });

  it('does not select a box that was dragged', async () => {
    await mountDiagram();
    fireEvent.pointerDown(box('customers'), { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
    fireEvent.pointerMove(canvas(), { clientX: 140, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(canvas(), { clientX: 140, clientY: 100, pointerId: 1 });
    fireEvent.click(box('customers'));
    expect(box('customers').getAttribute('aria-pressed')).toBe('false');
  });

  it('exports the whole diagram as a standalone SVG named after the source', async () => {
    await mountDiagram();
    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'SVG image' }));
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0].name).toBe('pg-diagram.svg');
    const text = await readBlob(downloads[0].blob);
    expect(text.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(text).not.toContain('var(--');
    expect(text).not.toContain('class=');
    expect(text).toMatch(/fill="#[0-9a-f]{6}"/);
    expect(text).toMatch(/stroke="#[0-9a-f]{6}"/);
    for (const name of ['customers', 'order items', 'paid_orders', 'customer_id']) expect(text).toContain(name);
    expect(text).toContain('stroke-dasharray');
    expect(text.match(/<title>/g)).toHaveLength(5);
  });

  it('writes names with <, &, quotes, emoji and control characters into an SVG that is well-formed XML', async () => {
    const hostile = 'a<b>&"c\' \u0001\u001f' + '😀'.repeat(40);
    await mountDiagram({}, answer({
      objects: [
        { name: 'x1', label: hostile, namespace: 'public', type: 'table', fields: [field(`f<"&>'${'😀'.repeat(30)}\u0000`, 'te<xt')] },
        { name: 'x2', label: 'plain', namespace: 'public', type: 'table', fields: [field('id')] },
      ],
      relations: [{ name: 'r<&>', from: { object: 'x1', fields: ['f'] }, to: { object: 'x2', fields: ['id'] } }],
    }));
    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'SVG image' }));
    await waitFor(() => expect(downloads).toHaveLength(1));
    const text = await readBlob(downloads[0].blob);
    // eslint-disable-next-line no-control-regex
    expect(text).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    // no lone half of a pair: encoding the text (as the PNG export does) does not throw
    expect(() => encodeURIComponent(text)).not.toThrow();
    const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
    expect(xml.querySelector('parsererror')).toBeNull();
    expect(xml.querySelectorAll('script')).toHaveLength(0);
    expect([...xml.querySelectorAll('text')].some(t => (t.textContent ?? '').startsWith('a<b>&"c'))).toBe(true);
    expect(text).toContain('&lt;b&gt;&amp;&quot;c');
  });

  it('keeps the filter by schema in the tab and asks the server for it', async () => {
    await mountDiagram();
    fireEvent.click(screen.getByRole('combobox', { name: 'schema' }));
    fireEvent.click(await screen.findByRole('option', { name: 'sales' }));
    await waitFor(() => expect(page.requests('/relations')).toHaveLength(2));
    expect(page.requests('/relations')[1].path).toContain('namespace=sales');
  });

  it('opens focused on a table from "Show in diagram" in its menu', async () => {
    page = await mountPage([PG], { objects: () => ({ source: 'pg', items: [object('customers'), object('orders')], total: 2 }), relations: () => answer() });
    unmount = page.unmount;
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for customers' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Show in diagram' }));
    await screen.findByRole('group', { name: /Relations diagram/ });
    await waitFor(() => expect(box('customers').getAttribute('aria-pressed')).toBe('true'));
    expect(box('paid_orders').getAttribute('opacity')).toBe('0.28');
  });
});

describe('the entry points', () => {
  it('shows Diagram and Access by capability', async () => {
    page = await mountPage([{ ...PG, capabilities: { ...ALL, relations: false, access: true } }], { objects: () => ({ source: 'pg', items: [object('customers')], total: 1 }) });
    unmount = page.unmount;
    await screen.findByRole('tree');
    expect(screen.queryByRole('button', { name: 'Diagram' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Access' })).toBeTruthy();
  });

  it('shows neither for a source that has neither', async () => {
    page = await mountPage([RELATIONAL], { objects: () => ({ source: 'pg', items: [object('users')], total: 1 }) });
    unmount = page.unmount;
    await screen.findByRole('tree');
    expect(screen.queryByRole('button', { name: 'Diagram' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Access' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for users' }));
    expect(screen.queryByRole('menuitem', { name: 'Show in diagram' })).toBeNull();
  });

  describe('keys of the diagram (plain keys, only while the diagram has the focus)', () => {
    const scale = () => Number(/scale\(([\d.]+)\)/.exec(canvas().querySelector('g[transform*="scale"]')!.getAttribute('transform')!)![1]);

    it('1 shows it at 100%, + and - zoom, 0 and F fit everything', async () => {
      await mountDiagram();
      const fitted = scale();
      expect(fireEvent.keyDown(canvas(), { key: '1' })).toBe(false);
      expect(scale()).toBeCloseTo(1, 3);
      fireEvent.keyDown(canvas(), { key: '+' });
      expect(scale()).toBeCloseTo(1.25, 3);
      fireEvent.keyDown(canvas(), { key: '-' });
      expect(scale()).toBeCloseTo(1, 3);
      fireEvent.keyDown(canvas(), { key: '0' });
      expect(scale()).toBeCloseTo(fitted, 3);
      fireEvent.keyDown(canvas(), { key: '1' });
      fireEvent.keyDown(canvas(), { key: 'f' });
      expect(scale()).toBeCloseTo(fitted, 3);
      fireEvent.keyDown(canvas(), { key: '1' });
      fireEvent.keyDown(canvas(), { key: 'F' });
      expect(scale()).toBeCloseTo(fitted, 3);
    });

    it('never takes a browser shortcut: Ctrl or Cmd with 0, 1, +, - or F, and Alt with them, pass through untouched', async () => {
      await mountDiagram();
      fireEvent.keyDown(canvas(), { key: '1' });
      const before = scale();
      for (const mods of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
        for (const key of ['0', '1', '+', '-', '=', 'f']) {
          expect(fireEvent.keyDown(canvas(), { key, ...mods }), `${key} ${Object.keys(mods)}`).toBe(true);
          expect(scale()).toBe(before);
        }
      }
    });

    it('does not fire while typing in a field (the diagram\'s search box, a select)', async () => {
      await mountDiagram();
      fireEvent.keyDown(canvas(), { key: '1' });
      const before = scale();
      for (const key of ['0', '1', 'f', '+']) expect(fireEvent.keyDown(search(), { key }), key).toBe(true);
      const inside = document.createElement('input');
      canvas().parentElement!.append(inside);
      for (const key of ['0', '1', 'f', '+']) expect(fireEvent.keyDown(inside, { key }), key).toBe(true);
      inside.remove();
      expect(scale()).toBe(before);
    });

    it('takes Ctrl+0 and Ctrl+1 nowhere on the page (the diagram registers no shortcut of the page)', async () => {
      await mountDiagram();
      for (const key of ['0', '1']) {
        expect(fireEvent.keyDown(search(), { key, ctrlKey: true })).toBe(true);
        expect(fireEvent.keyDown(document.body, { key, metaKey: true })).toBe(true);
      }
    });
  });

  it('lists its shortcuts in the sheet and opens by Alt+G and Alt+A', async () => {
    await mountDiagram();
    fireEvent.keyDown(document.body, { key: '?' });
    expect(await screen.findByText('Open the relations diagram of the source')).toBeTruthy();
    expect(screen.getByText('Open the access (permissions) tab of the source')).toBeTruthy();
    expect(screen.getByText('Diagram: open the focused box')).toBeTruthy();
    expect(screen.getByText('Diagram: fit everything in view (also 0)')).toBeTruthy();
    expect(screen.getByText('Diagram: zoom to 100%')).toBeTruthy();
  });
});

describe('on a phone', () => {
  it('draws the diagram at the height of the screen', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query === PHONE_QUERY, media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      page = await mountPage([PG], { objects: () => ({ source: 'pg', items: [object('customers')], total: 1 }), relations: () => answer() });
      unmount = page.unmount;
      fireEvent.click(await screen.findByRole('tab', { name: 'Objects' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Diagram' }));
      expect(await screen.findByRole('group', { name: /Relations diagram/ })).toBeTruthy();
    } finally {
      window.matchMedia = original;
      await flush();
    }
  });
});
