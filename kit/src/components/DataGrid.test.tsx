// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import DataGrid from './DataGrid';
import { stubPointerEvents } from './pointerTestUtils';

afterEach(cleanup);
stubPointerEvents();

const columns = [
  { key: 'id', label: 'id', type: 'integer', align: 'right' as const },
  { key: 'name', label: 'name', type: 'text' },
  { key: 'id#2', label: 'id', type: 'integer' },
];
const rows: unknown[][] = [
  [1, 'Ada', 10],
  [2, null, 20],
  [3, 'Linus', undefined],
];

function setup(extra: Partial<React.ComponentProps<typeof DataGrid>> = {}) {
  const props = {
    onSort: vi.fn(),
    onWidths: vi.fn(),
    onSelect: vi.fn(),
  };
  render(<DataGrid columns={columns} rows={rows} label="Result" emptyMessage="No rows" {...props} {...extra} />);
  return { ...props, grid: screen.getByRole('grid', { name: 'Result' }) };
}

const cell = (row: number, col: number) => within(screen.getAllByRole('row')[row]).getAllByRole(row === 0 ? 'columnheader' : 'gridcell')[col];

function stubCapture(el: HTMLElement) {
  el.setPointerCapture = vi.fn();
  el.releasePointerCapture = vi.fn();
}

describe('DataGrid', () => {
  it('is a grid with a header row and a row per result row; duplicate labels are fine', () => {
    setup();
    expect(screen.getAllByRole('row').length).toBe(4);
    const headers = screen.getAllByRole('columnheader');
    expect(headers.map(h => h.textContent)).toEqual(['idinteger', 'nametext', 'idinteger']);
    expect(cell(1, 1).textContent).toBe('Ada');
  });

  it('shows null and undefined as a dimmed NULL and everything else as text', () => {
    setup();
    expect(cell(2, 1).textContent).toBe('NULL');
    expect(cell(3, 2).textContent).toBe('NULL');
    expect(cell(1, 2).textContent).toBe('10');
  });

  it('shows an object or array as JSON, not [object Object]', () => {
    setup({ columns: [{ key: 'doc', label: 'doc' }], rows: [[{ a: [1, 2] }], [[3]]] });
    expect(cell(1, 0).textContent).toBe('{"a":[1,2]}');
    expect(cell(2, 0).textContent).toBe('[3]');
    expect(cell(1, 0).getAttribute('title')).toBe('{"a":[1,2]}');
  });

  it('names a column that has no type by its label alone (no reference to a missing id)', () => {
    setup({ columns: [{ key: 'a', label: 'alpha' }], rows: [[1]] });
    const header = screen.getAllByRole('columnheader')[0];
    const ids = (header.getAttribute('aria-labelledby') ?? '').split(' ');
    expect(ids).toHaveLength(1);
    expect(document.getElementById(ids[0])?.textContent).toBe('alpha');
  });

  it('lets renderCell override the cell and right-aligns', () => {
    const renderCell = vi.fn((value: unknown, column: { key: string }, rowIndex: number) => <b>{`${column.key}:${rowIndex}:${String(value)}`}</b>);
    setup({ renderCell });
    expect(cell(1, 1).textContent).toBe('name:0:Ada');
    expect(renderCell).toHaveBeenCalledWith(2, expect.objectContaining({ key: 'id' }), 1);
    cleanup();
    setup();
    expect(cell(1, 0).className).toContain('justify-end');
  });

  it('marks the sorted column and calls onSort with the key on a click and on Enter', () => {
    const { onSort } = setup({ sort: { key: 'name', direction: 'desc' } });
    expect(screen.getAllByRole('columnheader')[1].getAttribute('aria-sort')).toBe('descending');
    expect(screen.getAllByRole('columnheader')[0].getAttribute('aria-sort')).toBeNull();
    fireEvent.click(screen.getAllByRole('columnheader')[2]);
    expect(onSort).toHaveBeenLastCalledWith('id#2');
    fireEvent.keyDown(screen.getAllByRole('columnheader')[0], { key: 'Enter' });
    expect(onSort).toHaveBeenLastCalledWith('id');
  });

  it('has one tabbable cell and moves with the arrows, Home, End, PageUp and PageDown', () => {
    setup();
    const tabbable = screen.getAllByRole('gridcell').concat(screen.getAllByRole('columnheader')).filter(c => c.tabIndex === 0);
    expect(tabbable).toEqual([cell(0, 0)]);
    fireEvent.keyDown(cell(0, 0), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cell(1, 0));
    fireEvent.keyDown(cell(1, 0), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(cell(1, 1));
    fireEvent.keyDown(cell(1, 1), { key: 'End' });
    expect(document.activeElement).toBe(cell(1, 2));
    fireEvent.keyDown(cell(1, 2), { key: 'Home' });
    expect(document.activeElement).toBe(cell(1, 0));
    fireEvent.keyDown(cell(1, 0), { key: 'PageDown' });
    expect(document.activeElement).toBe(cell(3, 0));
    fireEvent.keyDown(cell(3, 0), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cell(3, 0));
    fireEvent.keyDown(cell(3, 0), { key: 'PageUp' });
    expect(document.activeElement).toBe(cell(0, 0));
    fireEvent.keyDown(cell(0, 0), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(cell(0, 0));
    expect(cell(3, 0).tabIndex).toBe(-1);
  });

  it('selects a row on a click, Enter and Space, and marks the selected row', () => {
    const { onSelect } = setup({ selected: 1 });
    expect(screen.getAllByRole('row')[2].getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByRole('row')[1].getAttribute('aria-selected')).toBe('false');
    fireEvent.click(cell(3, 1));
    expect(onSelect).toHaveBeenLastCalledWith(2);
    fireEvent.keyDown(cell(1, 0), { key: 'Enter' });
    expect(onSelect).toHaveBeenLastCalledWith(0);
    fireEvent.keyDown(cell(2, 0), { key: ' ' });
    expect(onSelect).toHaveBeenLastCalledWith(1);
  });

  it('sizes columns from widths and resizes by dragging the handle, down to 48px', () => {
    const { onWidths } = setup({ widths: { id: 100, name: 200 } });
    expect(cell(1, 0).style.width).toBe('100px');
    expect(cell(1, 1).style.width).toBe('200px');
    const handle = screen.getByRole('separator', { name: 'Resize column name' });
    stubCapture(handle);
    fireEvent.pointerDown(handle, { pointerId: 1, clientX: 300 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 340 });
    expect(onWidths).toHaveBeenLastCalledWith({ id: 100, name: 240 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 0 });
    expect(onWidths).toHaveBeenLastCalledWith({ id: 100, name: 48 });
    fireEvent.pointerUp(handle, { pointerId: 1 });
    onWidths.mockClear();
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 400 });
    expect(onWidths).not.toHaveBeenCalled();
  });

  it('resizes with Left and Right on the handle; dragging does not sort', () => {
    const { onWidths, onSort } = setup({ widths: { id: 100 } });
    const handle = screen.getAllByRole('separator', { name: 'Resize column id' })[0];
    expect(handle.getAttribute('aria-valuenow')).toBe('100');
    expect(handle.getAttribute('aria-valuemin')).toBe('48');
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onWidths).toHaveBeenLastCalledWith({ id: 116 });
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(onWidths).toHaveBeenLastCalledWith({ id: 84 });
    fireEvent.click(handle);
    expect(onSort).not.toHaveBeenCalled();
  });

  it('shows the empty message when there are no rows', () => {
    setup({ rows: [] });
    expect(screen.getByText('No rows')).toBeTruthy();
    expect(screen.getAllByRole('row').length).toBe(1);
  });

  describe('accessibility and resizing details', () => {
    it('shows no resize handles without onWidths', () => {
      setup({ onWidths: undefined });
      expect(screen.queryAllByRole('separator')).toEqual([]);
    });

    it('gives the handle aria-valuemax and keeps its name out of the column header name', () => {
      setup({ widths: { id: 100 } });
      const handle = screen.getAllByRole('separator', { name: 'Resize column id' })[0];
      expect(Number(handle.getAttribute('aria-valuemax'))).toBeGreaterThan(160);
      expect(screen.getAllByRole('columnheader')[0]).toHaveProperty('textContent', 'idinteger');
      expect(screen.getAllByRole('columnheader', { name: 'id integer' })[0]).toBe(screen.getAllByRole('columnheader')[0]);
      expect(screen.getByRole('columnheader', { name: 'name text' })).toBeTruthy();
    });

    it('stops resizing when the pointer capture is lost', () => {
      const { onWidths } = setup();
      const handle = screen.getByRole('separator', { name: 'Resize column name' });
      stubCapture(handle);
      fireEvent.pointerDown(handle, { pointerId: 1, clientX: 300 });
      fireEvent(handle, new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1 }));
      fireEvent.pointerMove(handle, { pointerId: 1, clientX: 340 });
      expect(onWidths).not.toHaveBeenCalled();
    });

    it('is reachable with the keyboard when there are rows but no columns', () => {
      setup({ columns: [], rows: [[], []] });
      expect(screen.getByRole('grid', { name: 'Result' }).tabIndex).toBe(0);
    });

    it('Cmd+Home and Cmd+End jump to the first and last cell like Ctrl', () => {
      setup();
      fireEvent.keyDown(cell(1, 1), { key: 'End', metaKey: true });
      expect(document.activeElement).toBe(cell(3, 2));
      fireEvent.keyDown(cell(3, 2), { key: 'Home', metaKey: true });
      expect(document.activeElement).toBe(cell(0, 0));
    });

    it('colours a selected row differently from a hovered one', () => {
      setup({ selected: 0 });
      const selected = screen.getAllByRole('row')[1].className;
      expect(selected).toContain('bg-primary/15');
      expect(screen.getAllByRole('row')[2].className).not.toContain('bg-primary/15');
    });

    it('reports the total through aria-rowcount and the page offset through aria-rowindex', () => {
      setup({ totalRows: 500, firstRow: 100 });
      expect(screen.getByRole('grid').getAttribute('aria-rowcount')).toBe('501');
      expect(screen.getAllByRole('row')[1].getAttribute('aria-rowindex')).toBe('102');
      cleanup();
      setup();
      expect(screen.getByRole('grid').getAttribute('aria-rowcount')).toBe('4');
      expect(screen.getAllByRole('row')[1].getAttribute('aria-rowindex')).toBe('2');
    });

    it('does not copy a long value into the title attribute whole', () => {
      setup({ rows: [['x'.repeat(5000), 'a', 'b']] });
      expect(cell(1, 0).getAttribute('title')!.length).toBeLessThanOrEqual(300);
    });
  });

  it('documents duplicate row keys: the caller must give unique ones (React warns, rows still render)', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup({ rowKey: () => 'same' });
    expect(screen.getAllByRole('row').length).toBe(4);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
