// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import Tree, { type TreeNode } from './Tree';

afterEach(cleanup);

const nodes: TreeNode[] = [
  {
    id: 'public', label: 'public', hasChildren: true, children: [
      { id: 'public.users', label: 'users', detail: '12 rows', badge: <span>T</span>, hasChildren: true, children: [{ id: 'public.users.id', label: 'id' }] },
      { id: 'public.orders', label: 'orders' },
    ],
  },
  { id: 'audit', label: 'audit', hasChildren: true },
  { id: 'views', label: 'views', hasChildren: true, loading: true },
];

function setup(expanded: string[] = ['public'], extra: Partial<React.ComponentProps<typeof Tree>> = {}) {
  const onToggle = vi.fn();
  const onActivate = vi.fn();
  const onContextMenu = vi.fn();
  const onSelect = vi.fn();
  render(
    <Tree
      nodes={nodes}
      expanded={new Set(expanded)}
      onToggle={onToggle}
      onActivate={onActivate}
      onContextMenu={onContextMenu}
      onSelect={onSelect}
      label="Objects"
      {...extra}
    />,
  );
  return { onToggle, onActivate, onContextMenu, onSelect, tree: screen.getByRole('tree', { name: 'Objects' }) };
}

const item = (name: string) => screen.getByRole('treeitem', { name: new RegExp(`^${name}`) });

describe('Tree', () => {
  it('shows expanded levels with level, expansion and selection state, and one tabbable item', () => {
    setup(['public'], { selected: 'public.orders' });
    const items = screen.getAllByRole('treeitem');
    expect(items.map(i => i.getAttribute('aria-level'))).toEqual(['1', '2', '2', '1', '1']);
    expect(item('public').getAttribute('aria-expanded')).toBe('true');
    expect(item('audit').getAttribute('aria-expanded')).toBe('false');
    expect(item('orders').getAttribute('aria-expanded')).toBeNull();
    expect(item('orders').getAttribute('aria-selected')).toBe('true');
    expect(item('users').getAttribute('aria-selected')).toBe('false');
    expect(items.filter(i => i.tabIndex === 0).length).toBe(1);
    expect(item('orders').tabIndex).toBe(0);
    expect(screen.queryByRole('treeitem', { name: 'id' })).toBeNull();
  });

  it('shows the detail and badge of a node', () => {
    setup();
    expect(item('users').textContent).toContain('12 rows');
    expect(item('users').textContent).toContain('T');
  });

  it('shows a loading row under an expanded node whose children are being fetched', () => {
    setup(['views']);
    expect(screen.getByText('Loading…')).toBeTruthy();
    cleanup();
    setup([]);
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('toggles with the chevron and selects on click', () => {
    const { onToggle, onSelect } = setup();
    fireEvent.click(item('audit').querySelector('[data-chevron]') as HTMLElement);
    expect(onToggle).toHaveBeenCalledWith(nodes[1], true);
    fireEvent.click(item('orders'));
    expect(onSelect).toHaveBeenCalledWith(nodes[0].children![1]);
  });

  it('moves with Up, Down, Home and End, skipping collapsed children', () => {
    const { tree } = setup();
    fireEvent.focus(item('public'));
    fireEvent.keyDown(item('public'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('users'));
    fireEvent.keyDown(item('users'), { key: 'ArrowDown' });
    fireEvent.keyDown(item('orders'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('audit'));
    fireEvent.keyDown(item('audit'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(item('orders'));
    fireEvent.keyDown(item('orders'), { key: 'End' });
    expect(document.activeElement).toBe(item('views'));
    fireEvent.keyDown(item('views'), { key: 'Home' });
    expect(document.activeElement).toBe(item('public'));
    expect(tree).toBeTruthy();
  });

  it('Right expands a closed node, then goes to its first child; Left collapses, then goes to the parent', () => {
    const { onToggle } = setup(['public']);
    fireEvent.keyDown(item('audit'), { key: 'ArrowRight' });
    expect(onToggle).toHaveBeenCalledWith(nodes[1], true);
    fireEvent.keyDown(item('public'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(item('users'));
    fireEvent.keyDown(item('users'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(item('public'));
    fireEvent.keyDown(item('public'), { key: 'ArrowLeft' });
    expect(onToggle).toHaveBeenLastCalledWith(nodes[0], false);
  });

  it('activates with Enter and a double click', () => {
    const { onActivate } = setup();
    fireEvent.keyDown(item('orders'), { key: 'Enter' });
    expect(onActivate).toHaveBeenCalledWith(nodes[0].children![1]);
    fireEvent.doubleClick(item('users'));
    expect(onActivate).toHaveBeenLastCalledWith(nodes[0].children![0]);
  });

  it('selects with Space', () => {
    const { onSelect } = setup();
    fireEvent.keyDown(item('orders'), { key: ' ' });
    expect(onSelect).toHaveBeenCalledWith(nodes[0].children![1]);
  });

  it('jumps with type-ahead', () => {
    setup(['public']);
    fireEvent.keyDown(item('public'), { key: 'a' });
    expect(document.activeElement).toBe(item('audit'));
  });

  it('opens the context menu on a right click, Shift+F10 and the ContextMenu key', () => {
    const { onContextMenu } = setup();
    fireEvent.contextMenu(item('orders'), { clientX: 30, clientY: 40 });
    expect(onContextMenu).toHaveBeenLastCalledWith(nodes[0].children![1], { x: 30, y: 40 });
    fireEvent.keyDown(item('users'), { key: 'F10', shiftKey: true });
    expect(onContextMenu).toHaveBeenLastCalledWith(nodes[0].children![0], expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }));
    fireEvent.keyDown(item('audit'), { key: 'ContextMenu' });
    expect(onContextMenu).toHaveBeenLastCalledWith(nodes[1], expect.any(Object));
    expect(onContextMenu).toHaveBeenCalledTimes(3);
  });

  it('renders trailing actions without selecting the row', () => {
    const { onSelect } = setup(['public'], { renderActions: node => <button type="button">More {node.label}</button> });
    fireEvent.click(screen.getByRole('button', { name: 'More orders' }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  describe('renderActions', () => {
    const actions = (node: TreeNode) => <button type="button">More {node.label}</button>;

    it('renders the actions outside the treeitem, so they do not become part of its name', () => {
      setup(['public'], { renderActions: actions });
      const row = item('orders');
      const button = screen.getByRole('button', { name: 'More orders' });
      expect(row.contains(button)).toBe(false);
      expect(row.getAttribute('aria-label') ?? row.textContent).not.toContain('More');
      expect(screen.getByRole('treeitem', { name: /^orders$/ })).toBe(row);
    });

    it('takes the actions out of the Tab order (the context menu is the keyboard path)', () => {
      setup(['public'], { renderActions: actions });
      for (const b of screen.getAllByRole('button')) expect(b.tabIndex).toBe(-1);
    });

    it('keeps the actions reachable with the pointer and does not select or activate the row', () => {
      const { onSelect, onActivate } = setup(['public'], { renderActions: actions });
      fireEvent.click(screen.getByRole('button', { name: 'More orders' }));
      fireEvent.doubleClick(screen.getByRole('button', { name: 'More orders' }));
      expect(onSelect).not.toHaveBeenCalled();
      expect(onActivate).not.toHaveBeenCalled();
    });

    it('describes the rows with actionsLabel only when it is given', () => {
      setup(['public'], { renderActions: actions, actionsLabel: 'Press Shift+F10 for actions' });
      const describedBy = item('orders').getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy!)?.textContent).toBe('Press Shift+F10 for actions');
      cleanup();
      setup(['public'], { renderActions: actions });
      expect(item('orders').getAttribute('aria-describedby')).toBeNull();
    });
  });

  it('moves the focus to the closest remaining row when the focused row disappears', () => {
    const props = { onToggle: vi.fn(), onActivate: vi.fn(), label: 'Objects' };
    const { rerender } = render(<Tree nodes={nodes} expanded={new Set(['public'])} {...props} />);
    const orders = item('orders');
    orders.focus();
    expect(document.activeElement).toBe(orders);
    rerender(<Tree nodes={nodes} expanded={new Set()} {...props} />);
    expect(document.activeElement).toBe(item('public'));
    expect(item('public').tabIndex).toBe(0);
  });

  it('does not take the focus when it was somewhere else', () => {
    const props = { onToggle: vi.fn(), onActivate: vi.fn(), label: 'Objects' };
    const outside = document.body.appendChild(document.createElement('input'));
    const { rerender } = render(<Tree nodes={nodes} expanded={new Set(['public'])} {...props} />);
    item('orders').focus();
    outside.focus();
    rerender(<Tree nodes={nodes} expanded={new Set()} {...props} />);
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});

describe('list variant', () => {
  it('makes rows at least 52px tall with a divider, and a fixed actions cell', () => {
    setup(['public'], { variant: 'list', renderActions: node => <button type="button">More {node.label}</button> });
    const row = screen.getByRole('treeitem', { name: /users/ }).parentElement!;
    expect(row.className).toContain('min-h-[52px]');
    expect(row.className).toContain('px-4');
    expect(row.parentElement!.className).toContain('border-b border-border');
    expect(screen.getByRole('button', { name: 'More users' }).parentElement!.className).toContain('sm:w-36');
  });
});
