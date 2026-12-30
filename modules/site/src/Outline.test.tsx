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
  return { select: vi.fn(), edit: vi.fn(), remove: vi.fn(), duplicate: vi.fn(), moveBy: vi.fn(), nest: vi.fn(), unnest: vi.fn(), toggleHide: vi.fn(), copy: vi.fn(), paste: vi.fn(), addInside: vi.fn(), drop: vi.fn(), hover: vi.fn() } as never;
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

describe('the layers: folds, the eye and the hover link', () => {
  const names = () => screen.getAllByRole('treeitem').map(r => r.getAttribute('data-row-id'));

  it('lists the children of a folded block no more, and says which blocks can be folded', () => {
    mount(sample(), { collapsed: new Set(['s']) });
    expect(names()).toEqual(['h', 's', 'z']);
    const items = screen.getAllByRole('treeitem');
    expect(items[1].getAttribute('aria-expanded')).toBe('false');
    expect(items[0].getAttribute('aria-expanded')).toBeNull();
    expect(screen.getByRole('button', { name: 'Expand Section' })).toBeTruthy();
  });

  it('folds and unfolds from the chevron without selecting the row', () => {
    const onToggle = vi.fn();
    const { actions } = mount(sample(), { onToggleCollapse: onToggle });
    expect(screen.getAllByRole('treeitem')[1].getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Section' }));
    expect(onToggle).toHaveBeenCalledWith('s', true);
    expect(actions.select).not.toHaveBeenCalled();
  });

  it('folds with ArrowLeft, unfolds with ArrowRight, and moves to the parent or the first child', () => {
    const onToggle = vi.fn();
    const { actions, same } = mount(sample(), { selectedId: 's', onToggleCollapse: onToggle });
    const row = (id: string) => screen.getAllByRole('treeitem').find(r => r.getAttribute('data-row-id') === id)!;
    fireEvent.keyDown(row('s'), { key: 'ArrowLeft' });
    expect(onToggle).toHaveBeenLastCalledWith('s', true);
    // open: ArrowRight goes into the block
    fireEvent.keyDown(row('s'), { key: 'ArrowRight' });
    expect(actions.select).toHaveBeenLastCalledWith('c');
    // a leaf goes to its parent
    fireEvent.keyDown(row('a'), { key: 'ArrowLeft' });
    expect(actions.select).toHaveBeenLastCalledWith('c');
    same({ selectedId: 's', collapsed: new Set(['s']), onToggleCollapse: onToggle });
    fireEvent.keyDown(row('s'), { key: 'ArrowRight' });
    expect(onToggle).toHaveBeenLastCalledWith('s', false);
  });

  it('walks only the rows that are listed', () => {
    const { actions } = mount(sample(), { selectedId: 's', collapsed: new Set(['s']) });
    const row = screen.getAllByRole('treeitem')[1];
    fireEvent.keyDown(row, { key: 'ArrowDown' });
    expect(actions.select).toHaveBeenLastCalledWith('z');
    fireEvent.keyDown(row, { key: 'End' });
    expect(actions.select).toHaveBeenLastCalledWith('z');
  });

  it('keeps the tab stop on a listed row when the selected block is folded away', () => {
    mount(sample(), { selectedId: 'a', collapsed: new Set(['s']) });
    const items = screen.getAllByRole('treeitem');
    expect(items.map(r => r.tabIndex)).toEqual([0, -1, -1]);
  });

  it('has an eye per row for the device chosen in the top bar', () => {
    const { actions, same } = mount(sample(), { device: 'tablet' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Hide Hero on Tablet' })[0]);
    expect(actions.toggleHide).toHaveBeenCalledWith('h', 'tablet');
    expect(actions.select).not.toHaveBeenCalled();
    same({ device: 'mobile' });
    expect(screen.getByRole('button', { name: 'Hide Hero on Mobile' })).toBeTruthy();
  });

  it('shows the eye closed for a block hidden on that device only', () => {
    const doc = docOf({ ...leaf('x', 'hero', { title: 'T' }), hideOn: ['mobile'] }, leaf('y'));
    const { actions } = mount(doc, { device: 'mobile' });
    const eye = screen.getByRole('button', { name: 'Show Hero on Mobile' });
    expect(screen.getByRole('button', { name: 'Hide Rich text on Mobile' })).toBeTruthy();
    fireEvent.click(eye);
    expect(actions.toggleHide).toHaveBeenCalledWith('x', 'mobile');
    // on another device the same block is shown
    cleanup();
    mount(doc, { device: 'desktop' });
    expect(screen.getByRole('button', { name: 'Hide Hero on Desktop' })).toBeTruthy();
  });

  it('has no eye for a viewer', () => {
    mount(sample(), { readOnly: true });
    expect(screen.queryByRole('button', { name: /^Hide / })).toBeNull();
  });

  it('tells the canvas which row the pointer is on, and marks the row the canvas has the pointer on', () => {
    const { actions, same } = mount(sample());
    const row = screen.getAllByRole('treeitem')[0];
    fireEvent.mouseEnter(row);
    expect(actions.hover).toHaveBeenLastCalledWith('h');
    fireEvent.mouseLeave(row);
    expect(actions.hover).toHaveBeenLastCalledWith(null);
    expect(row.getAttribute('data-hovered')).toBeNull();
    same({ hoveredId: 'z' });
    const items = screen.getAllByRole('treeitem');
    expect(items[6].getAttribute('data-hovered')).toBe('true');
    expect(items.filter(r => r.getAttribute('data-hovered'))).toHaveLength(1);
  });

  it('brings a selected row into view', () => {
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    const { same } = mount(sample());
    expect(into).not.toHaveBeenCalled();
    same({ selectedId: 'b' });
    expect(into).toHaveBeenCalledWith({ block: 'nearest' });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (Element.prototype as any).scrollIntoView;
  });
});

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

  it('offers duplicate and delete inline on the selected row only, and the rest in its menu', async () => {
    const { actions } = mount(sample(), { selectedId: 'z', canPaste: true });
    expect(screen.getAllByRole('button', { name: 'Duplicate' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(actions.duplicate).toHaveBeenCalledWith('z');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(actions.remove).toHaveBeenCalledWith('z');
    // move up and down are in the menu; the last block cannot go down
    expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect((await screen.findByRole('menuitem', { name: 'Move down' })).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move up' }));
    expect(actions.moveBy).toHaveBeenLastCalledWith('z', -1);
  });

  it('keeps the menu complete: nest, add, copy, paste, select the parent and hide per device', async () => {
    const { actions } = mount(sample(), { selectedId: 'b', canPaste: true });
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const names = (await screen.findAllByRole('menuitem')).map(i => i.textContent);
    expect(names).toEqual(['Move up', 'Move down', 'Nest into previous', 'Move out', 'Add block after', 'Copy', 'Paste', 'Duplicate', 'Select parent', 'Hide on Mobile', 'Hide on Tablet', 'Hide on Desktop', 'Delete']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Select parent' }));
    expect(actions.select).toHaveBeenLastCalledWith('c');
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Hide on Tablet' }));
    expect(actions.toggleHide).toHaveBeenLastCalledWith('b', 'tablet');
  });

  it('says "add inside" for a container and has no parent to select at the top level', async () => {
    mount(sample(), { selectedId: 's' });
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Add block inside' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Select parent' })).toBeNull();
  });

  it('opens the same menu with Shift+F10, the ContextMenu key and a right click, on the row', async () => {
    const { actions } = mount(sample(), { selectedId: 'z' });
    const row = screen.getAllByRole('treeitem')[6];
    fireEvent.keyDown(row, { key: 'F10', shiftKey: true });
    expect(actions.select).toHaveBeenLastCalledWith('z');
    expect(await screen.findByRole('menu', { name: 'Block menu' })).toBeTruthy();
    expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toContain('Move up');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.keyDown(row, { key: 'ContextMenu' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy' }));
    expect(actions.copy).toHaveBeenCalledWith('z');
    fireEvent.contextMenu(row);
    expect(await screen.findByRole('menu', { name: 'Block menu' })).toBeTruthy();
  });

  it('does not insert anything when a row is selected: same rows, same height class, no action row', () => {
    const { same } = mount(sample());
    const before = screen.getAllByRole('treeitem').map(r => r.className.match(/\bh-8\b/)?.[0]);
    same({ selectedId: 'a' });
    const rows = screen.getAllByRole('treeitem');
    expect(rows).toHaveLength(7);
    expect(rows.map(r => r.className.match(/\bh-8\b/)?.[0])).toEqual(before);
    expect(before.every(h => h === 'h-8')).toBe(true);
    expect(screen.queryByRole('group', { name: /^Actions for/ })).toBeNull();
    // the buttons are inside the row's own line
    expect(within(rows[3]).getByRole('button', { name: 'Duplicate' })).toBeTruthy();
    expect(within(rows[3]).getByRole('button', { name: 'More actions' })).toBeTruthy();
  });

  it('shows the inline buttons of the hovered row, with tooltips, and not those of the others', () => {
    mount(sample(), { selectedId: 'z' });
    const rows = screen.getAllByRole('treeitem');
    expect(within(rows[0]).queryByRole('button', { name: 'Duplicate' })).toBeNull();
    fireEvent.mouseEnter(rows[0]);
    const dup = within(rows[0]).getByRole('button', { name: 'Duplicate' });
    expect(dup.getAttribute('title')).toBe('Duplicate');
    expect(within(rows[0]).getByRole('button', { name: 'Delete' }).getAttribute('title')).toBe('Delete');
    expect(within(rows[0]).getByRole('button', { name: 'More actions' }).getAttribute('title')).toBeNull();
    expect(within(rows[0]).getByRole('button', { name: /^Hide Hero on Desktop/ }).getAttribute('title')).toContain('Hide Hero');
    fireEvent.mouseLeave(rows[0]);
    expect(within(rows[0]).queryByRole('button', { name: 'Duplicate' })).toBeNull();
  });

  it('draws one indent guide per level above the row, an icon per block type and the selected bar', () => {
    mount(sample(), { selectedId: 'a' });
    const rows = screen.getAllByRole('treeitem');
    expect(rows.map(r => r.querySelectorAll('[data-guide]').length)).toEqual([0, 0, 1, 2, 2, 1, 0]);
    expect(rows.map(r => r.querySelector('svg[data-icon]')?.getAttribute('data-icon'))).toEqual(['hero', 'frame', 'columns', 'text', 'text', 'text', 'text']);
    expect(rows.filter(r => r.querySelector('[data-testid="layer-bar"]')).map(r => r.getAttribute('data-row-id'))).toEqual(['a']);
  });

  it('leaves the keyboard on the row: the inline buttons are no tab stops', () => {
    mount(sample(), { selectedId: 'z' });
    const row = screen.getAllByRole('treeitem')[6];
    for (const b of within(row).getAllByRole('button')) expect(b.tabIndex).toBe(-1);
    expect(row.tabIndex).toBe(0);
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
    expect(screen.getByText('This page has no blocks yet')).toBeTruthy();
    expect(screen.queryByRole('tree')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add your first block' }));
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
    expect(h.onMove).toHaveBeenCalledWith(['outer', 'inner'], expect.objectContaining({ x: 5, y: 7 }), doc.getElementById('word'));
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

  it('reports a double click with its target, and the text cursor rule is only added for editable pages', () => {
    const doc = frameDoc();
    const onDoubleClick = vi.fn();
    const attached = attachPreview(doc, { onClick: vi.fn(), onDoubleClick });
    const word = doc.getElementById('word')!;
    word.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 4, clientY: 6 }));
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
    expect(onDoubleClick.mock.calls[0][0]).toBe(word);
    expect(onDoubleClick.mock.calls[0][1]).toEqual(['outer', 'inner']);
    expect(onDoubleClick.mock.calls[0][2]).toMatchObject({ x: 4, y: 6 });
    const style = doc.head.querySelector('style[data-qd-editor]')!;
    attached.setEditable(true);
    expect(style.textContent).toContain('[data-qs-field]{cursor:text}');
    expect(style.textContent).toContain('[data-qs-part] [data-qs-field]{cursor:pointer}');
    attached.setEditable(false);
    expect(style.textContent).toBe('[data-block-id]{cursor:pointer}');
  });

  it('leaves the browser menu alone inside text that is being edited', () => {
    const doc = frameDoc();
    attachPreview(doc, { onClick: vi.fn(), onContextMenu: vi.fn() });
    const word = doc.getElementById('word')!;
    word.setAttribute('contenteditable', 'plaintext-only');
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    word.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(false);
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
