// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { catalog, type PageDocument } from '@qodalis/site-engine';
import Outline, { type OutlineActions } from './editor/Outline';
import { flatten, updateSettings } from './editor/model';
import { CATEGORIES, addTarget, pasteTarget, planDrop, rowInfo, summaryOf } from './editor/outlineModel';
import { box, docOf, leaf } from './editor/testing';
import { attachPreview } from './editor/previewAttach';

afterEach(cleanup);

const text = (id: string, body = `Text ${id}`) => leaf(id, 'richText', { body });
const sample = (): PageDocument =>
  docOf(
    leaf('h', 'hero', { title: 'Welcome **home**' }),
    box('s', 'section', [box('c', 'columns', [text('a'), text('b')]), text('t')]),
    text('z'),
  );

function actionsMock(): OutlineActions & { [K in keyof OutlineActions]: ReturnType<typeof vi.fn> } {
  return { select: vi.fn(), edit: vi.fn(), remove: vi.fn(), duplicate: vi.fn(), moveBy: vi.fn(), nest: vi.fn(), unnest: vi.fn(), toggleHide: vi.fn(), copy: vi.fn(), paste: vi.fn(), addInside: vi.fn(), drop: vi.fn() } as never;
}

function mount(doc: PageDocument, props: Partial<React.ComponentProps<typeof Outline>> = {}) {
  const actions = actionsMock();
  const rows = flatten(doc);
  const node = (d: PageDocument, r: ReturnType<typeof flatten>, p: Partial<React.ComponentProps<typeof Outline>> = {}) => (
    <Outline doc={d} rows={r} catalog={catalog} selectedId={null} errored={new Set()} readOnly={false} canPaste={false} actions={actions} {...props} {...p} />
  );
  const view = render(node(doc, rows));
  return { actions, view, again: (d: PageDocument, p: Partial<React.ComponentProps<typeof Outline>> = {}) => view.rerender(node(d, flatten(d), p)), same: (p: Partial<React.ComponentProps<typeof Outline>>) => view.rerender(node(doc, rows, p)) };
}

describe('outline model', () => {
  it('summarises a block by its first filled text setting, without markdown marks', () => {
    expect(summaryOf(leaf('x', 'hero', { title: 'Welcome **home**', text: 'other' }))).toBe('Welcome home');
    expect(summaryOf(leaf('x', 'hero', { title: '  ', text: 'Second' }))).toBe('Second');
    expect(summaryOf(leaf('x', 'spacer', { size: 'm' }))).toBe('');
    expect(summaryOf(leaf('x', 'richText', { body: 'a'.repeat(100) })).length).toBe(60);
  });

  it('puts a new block inside the selected container, else after the selected block, else at the end', () => {
    const doc = sample();
    expect(addTarget(doc, catalog, null, 'hero')).toEqual({ target: { parentId: null }, where: 'end' });
    expect(addTarget(doc, catalog, 'h', 'cta')).toEqual({ target: { parentId: null, index: 1 }, where: 'after' });
    expect(addTarget(doc, catalog, 's', 'cta')).toEqual({ target: { parentId: 's' }, where: 'inside' });
    // a section does not go into a section: it falls back to after the selected one
    expect(addTarget(doc, catalog, 's', 'section')).toEqual({ target: { parentId: null, index: 2 }, where: 'after' });
  });

  it('refuses where the parent does not accept the block, and at 300 blocks', () => {
    const doc = sample();
    // a section cannot go after a block that sits in a columns block
    expect(addTarget(doc, catalog, 'a', 'section')).toEqual({ problem: 'not_allowed' });
    const full = docOf(...Array.from({ length: 300 }, (_, i) => text(`b${i}`)));
    expect(addTarget(full, catalog, null, 'hero')).toEqual({ problem: 'limit' });
  });

  it('pastes inside a selected container, after another block, at the end without a selection', () => {
    const doc = sample();
    expect(pasteTarget(doc, catalog, 's')).toEqual({ parentId: 's' });
    expect(pasteTarget(doc, catalog, 'h')).toEqual({ parentId: null, index: 1 });
    expect(pasteTarget(doc, catalog, null)).toEqual({ parentId: null });
  });

  it('plans a drop from where the pointer is on the row', () => {
    const doc = sample();
    // top half of a leaf: before; bottom half: after (the index counts after the dragged block left its list)
    expect(planDrop(doc, catalog, 'z', 'h', 0.2)).toMatchObject({ zone: 'before', valid: true, target: { parentId: null, index: 0 } });
    expect(planDrop(doc, catalog, 'h', 'z', 0.8)).toMatchObject({ zone: 'after', valid: true, target: { parentId: null, index: 2 } });
    // the middle of a container nests (at the end)
    expect(planDrop(doc, catalog, 'h', 's', 0.5)).toMatchObject({ zone: 'inside', valid: true, target: { parentId: 's' } });
    // the bottom of an open container is its first child
    expect(planDrop(doc, catalog, 'h', 's', 0.9)).toMatchObject({ zone: 'inside', valid: true, target: { parentId: 's', index: 0 } });
    expect(planDrop(doc, catalog, 'h', 'h', 0.5)).toBeNull();
  });

  it('refuses a drop into itself, too deep or into a block that does not take it, with the reason', () => {
    const doc = sample();
    expect(planDrop(doc, catalog, 's', 'a', 0.2)).toMatchObject({ valid: false, reason: 'self' });
    // section > columns > richText is 3 deep: a columns block holding a text cannot go below it
    const deep = docOf(box('s', 'section', [box('c', 'columns', [text('a')])]), box('c2', 'columns', [text('x')]));
    expect(planDrop(deep, catalog, 'c2', 'a', 0.2)).toMatchObject({ valid: false, reason: 'depth' });
    expect(planDrop(sample(), catalog, 's', 'a', 0.9)).toMatchObject({ valid: false });
    expect(planDrop(docOf(box('s1', 'section', [text('t1')]), box('s2', 'section', [text('t2')])), catalog, 's1', 't2', 0.2)).toMatchObject({ valid: false, reason: 'not_allowed' });
  });

  it('knows what the selected row can do', () => {
    const doc = sample();
    expect(rowInfo(doc, catalog, 'h')).toEqual({ first: true, last: false, canNest: false, canUnnest: false });
    expect(rowInfo(doc, catalog, 's')).toMatchObject({ canNest: false, canUnnest: false });
    expect(rowInfo(doc, catalog, 'z')).toMatchObject({ last: true, canNest: true });
    expect(rowInfo(doc, catalog, 'b')).toMatchObject({ first: false, last: true, canUnnest: true });
    expect(rowInfo(doc, catalog, 'nope')).toBeNull();
    expect(CATEGORIES).toEqual(['layout', 'content', 'media', 'marketing', 'form']);
  });
});

describe('Outline', () => {
  it('shows one row per block as a tree: levels, summaries and the roving tab stop', () => {
    mount(sample());
    expect(screen.getByRole('tree', { name: 'Outline' })).toBeTruthy();
    const rows = screen.getAllByRole('treeitem');
    expect(rows).toHaveLength(7);
    expect(rows.map(r => r.getAttribute('aria-level'))).toEqual(['1', '1', '2', '3', '3', '2', '1']);
    expect(rows[0].getAttribute('aria-label')).toContain('Welcome home');
    // one tab stop: the first row when nothing is selected
    expect(rows.map(r => r.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1]);
  });

  it('marks the selected row, the blocks with errors and the hidden ones', () => {
    const doc = updateSettings(sample(), 'z', {});
    const hidden = { ...doc, blocks: doc.blocks.map(b => (b.id === 'z' ? { ...b, hideOn: ['mobile' as const, 'tablet' as const] } : b)) };
    mount(hidden, { selectedId: 'z', errored: new Set(['h']) });
    const rows = screen.getAllByRole('treeitem');
    expect(rows[6].getAttribute('aria-selected')).toBe('true');
    expect(rows[6].tabIndex).toBe(0);
    expect(rows[0].tabIndex).toBe(-1);
    expect(within(rows[0]).getByRole('img', { name: 'Has errors' })).toBeTruthy();
    expect(within(rows[6]).getByRole('img', { name: 'Hidden on Mobile, Tablet' })).toBeTruthy();
  });

  it('selects with a click and goes to the form with Enter or a double click', () => {
    const { actions } = mount(sample());
    const row = screen.getAllByRole('treeitem')[2];
    fireEvent.click(row);
    expect(actions.select).toHaveBeenCalledWith('c');
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(actions.edit).toHaveBeenCalledWith('c');
    fireEvent.doubleClick(screen.getAllByRole('treeitem')[0]);
    expect(actions.edit).toHaveBeenCalledWith('h');
  });

  it('moves the selection with the arrow keys, Home and End', () => {
    const { actions } = mount(sample(), { selectedId: 'c' });
    const row = () => screen.getAllByRole('treeitem')[2];
    fireEvent.keyDown(row(), { key: 'ArrowDown' });
    expect(actions.select).toHaveBeenLastCalledWith('a');
    fireEvent.keyDown(row(), { key: 'ArrowUp' });
    expect(actions.select).toHaveBeenLastCalledWith('s');
    fireEvent.keyDown(row(), { key: 'Home' });
    expect(actions.select).toHaveBeenLastCalledWith('h');
    fireEvent.keyDown(row(), { key: 'End' });
    expect(actions.select).toHaveBeenLastCalledWith('z');
  });

  it('deletes with Delete and moves with Alt+Up and Alt+Down', () => {
    const { actions } = mount(sample(), { selectedId: 'z' });
    const row = screen.getAllByRole('treeitem')[6];
    fireEvent.keyDown(row, { key: 'ArrowUp', altKey: true });
    expect(actions.moveBy).toHaveBeenLastCalledWith('z', -1);
    fireEvent.keyDown(row, { key: 'ArrowDown', altKey: true });
    expect(actions.moveBy).toHaveBeenLastCalledWith('z', 1);
    fireEvent.keyDown(row, { key: 'Delete' });
    expect(actions.remove).toHaveBeenCalledWith('z');
  });

  it('ignores the keys of a button inside a row', () => {
    const { actions } = mount(sample(), { selectedId: 'z' });
    fireEvent.keyDown(within(screen.getAllByRole('treeitem')[6]).getByRole('button', { name: 'Delete' }), { key: 'Delete' });
    expect(actions.remove).not.toHaveBeenCalled();
  });

  it('offers the actions of the selected row only, and runs them', () => {
    const { actions } = mount(sample(), { selectedId: 'z', canPaste: true });
    expect(screen.getAllByRole('button', { name: 'Duplicate' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(actions.duplicate).toHaveBeenCalledWith('z');
    fireEvent.click(screen.getByRole('button', { name: 'Move up' }));
    expect(actions.moveBy).toHaveBeenLastCalledWith('z', -1);
    // the last block cannot go down
    expect((screen.getByRole('button', { name: 'Move down' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(actions.remove).toHaveBeenCalledWith('z');
  });

  it('has no drag handle and no editing actions in a read-only outline', () => {
    mount(sample(), { selectedId: 'z', readOnly: true });
    expect(screen.queryByRole('button', { name: /^Drag/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Duplicate' })).toBeNull();
    expect(screen.getAllByRole('treeitem')).toHaveLength(7);
  });

  it('shows what to do on an empty page', () => {
    const { actions } = mount(docOf());
    expect(screen.getByText('Add your first block')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Choose a block' }));
    expect(actions.addInside).toHaveBeenCalledWith('');
  });
});

describe('Outline with 300 blocks', () => {
  const big = () => docOf(...Array.from({ length: 300 }, (_, i) => text(`b${i}`, `Block ${i}`)));

  it('renders only the edited row when a text changes', () => {
    const onRowRender = vi.fn();
    const doc = big();
    const { again } = mount(doc, { onRowRender });
    expect(onRowRender).toHaveBeenCalledTimes(300);
    onRowRender.mockClear();
    again(updateSettings(doc, 'b150', { body: 'Block 150 changed' }), { onRowRender });
    expect(onRowRender.mock.calls.map(c => c[0])).toEqual(['b150']);
    expect(screen.getAllByRole('treeitem')[150].getAttribute('aria-label')).toContain('changed');
  });

  it('renders only the rows that gain or lose the selection', () => {
    const onRowRender = vi.fn();
    const { same } = mount(big(), { onRowRender });
    onRowRender.mockClear();
    same({ selectedId: 'b10', onRowRender });
    expect(onRowRender.mock.calls.map(c => c[0]).sort()).toEqual(['b0', 'b10']);
    onRowRender.mockClear();
    same({ selectedId: 'b20', onRowRender });
    expect(onRowRender.mock.calls.map(c => c[0]).sort()).toEqual(['b10', 'b20']);
  });
});

describe('attachPreview', () => {
  const frameDoc = () => {
    const doc = document.implementation.createHTMLDocument('page');
    doc.body.innerHTML = `
      <header><a id="nav" href="/other">Menu</a></header>
      <section data-block-id="outer"><div data-block-id="inner"><button id="go" type="submit">Go</button><span id="word">word</span></div><p id="side">side</p></section>
      <form id="f" data-block-id="form"><input id="email" /></form>`;
    return doc;
  };
  const click = (el: Element) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return event;
  };

  it('reports the path to the innermost block under a click and stops the click', () => {
    const doc = frameDoc();
    const onClick = vi.fn();
    attachPreview(doc, { onClick });
    const event = click(doc.getElementById('word')!);
    expect(onClick.mock.calls[0][0]).toEqual(['outer', 'inner']);
    expect(event.defaultPrevented).toBe(true);
    click(doc.getElementById('side')!);
    expect(onClick.mock.calls[1][0]).toEqual(['outer']);
  });

  it('stops links outside the blocks (an empty path) and submits', () => {
    const doc = frameDoc();
    const onClick = vi.fn();
    attachPreview(doc, { onClick });
    expect(click(doc.getElementById('nav')!).defaultPrevented).toBe(true);
    expect(onClick.mock.calls[0][0]).toEqual([]);
    const submit = new Event('submit', { bubbles: true, cancelable: true });
    doc.getElementById('email')!.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
  });

  it('reports hover, press, context menu and keys, but not keys typed in the page\'s own fields', () => {
    const doc = frameDoc();
    const h = { onClick: vi.fn(), onMove: vi.fn(), onLeave: vi.fn(), onDown: vi.fn(), onContextMenu: vi.fn(), onKey: vi.fn() };
    attachPreview(doc, h);
    doc.getElementById('word')!.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 7 }));
    expect(h.onMove).toHaveBeenCalledWith(['outer', 'inner'], expect.objectContaining({ x: 5, y: 7 }));
    doc.getElementById('word')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(h.onDown).toHaveBeenCalledTimes(1);
    doc.getElementById('word')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 }));
    expect(h.onDown).toHaveBeenCalledTimes(1);
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    doc.getElementById('side')!.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    expect(h.onContextMenu.mock.calls[0][0]).toEqual(['outer']);
    doc.documentElement.dispatchEvent(new MouseEvent('pointerleave'));
    expect(h.onLeave).toHaveBeenCalled();
    doc.getElementById('word')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(h.onKey).toHaveBeenCalledTimes(1);
    doc.getElementById('email')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(h.onKey).toHaveBeenCalledTimes(1);
  });

  it('only puts the cursor rule in the page and scrolls a block into view on request', () => {
    const doc = frameDoc();
    const inner = doc.querySelector('[data-block-id="inner"]') as HTMLElement;
    const scroll = vi.fn();
    inner.scrollIntoView = scroll;
    const attached = attachPreview(doc, { onClick: vi.fn() });
    const style = doc.head.querySelector('style[data-qd-editor]')!;
    expect(style.textContent).toBe('[data-block-id]{cursor:pointer}');
    attached.setSelected('inner', false);
    expect(scroll).not.toHaveBeenCalled();
    attached.setSelected('inner', true);
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    expect(doc.head.querySelectorAll('style[data-qd-editor]')).toHaveLength(1);
  });

  it('stops listening and removes its style when disposed', () => {
    const doc = frameDoc();
    const onClick = vi.fn();
    const attached = attachPreview(doc, { onClick });
    attached.dispose();
    expect(doc.head.querySelector('style[data-qd-editor]')).toBeNull();
    click(doc.getElementById('word')!);
    expect(onClick).not.toHaveBeenCalled();
  });
});
