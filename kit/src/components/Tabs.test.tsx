// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import Tabs, { tabId } from './Tabs';

afterEach(cleanup);

const tabs = [
  { id: 'a', label: 'Query 1', closable: true },
  { id: 'b', label: 'Query 2', closable: true, dirty: true },
  { id: 'c', label: 'Users' },
];

function setup(extra: Partial<React.ComponentProps<typeof Tabs>> = {}) {
  const onChange = vi.fn();
  const onClose = vi.fn();
  const onRename = vi.fn();
  const onAdd = vi.fn();
  render(<Tabs idPrefix="q" tabs={tabs} active="a" onChange={onChange} onClose={onClose} onRename={onRename} onAdd={onAdd} label="Queries" {...extra} />);
  return { onChange, onClose, onRename, onAdd };
}

describe('Tabs', () => {
  it('is a tablist of tabs with ids, selection and one tabbable tab', () => {
    setup();
    expect(screen.getByRole('tablist', { name: 'Queries' })).toBeTruthy();
    const items = screen.getAllByRole('tab');
    expect(items.map(t => t.id)).toEqual(['q-tab-a', 'q-tab-b', 'q-tab-c']);
    expect(items.map(t => t.id)).toEqual(['a', 'b', 'c'].map(id => tabId('q', id)));
    expect(items.map(t => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(items.map(t => t.tabIndex)).toEqual([0, -1, -1]);
  });

  it('moves and activates with the arrows, Home and End', () => {
    const { onChange } = setup();
    const first = screen.getByRole('tab', { name: /Query 1/ });
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('b');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: /Query 2/ }));
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('c');
    fireEvent.keyDown(first, { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith('c');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Users' }), { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith('a');
  });

  it('changes tab on click', () => {
    const { onChange } = setup();
    fireEvent.click(screen.getByRole('tab', { name: 'Users' }));
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('closes with the close button, a middle click and Delete; only closable tabs have one', () => {
    const { onClose } = setup();
    expect(screen.getAllByRole('button', { name: /^Close / }).length).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Close Query 2' }));
    expect(onClose).toHaveBeenLastCalledWith('b');
    fireEvent(screen.getByRole('tab', { name: /Query 1/ }), new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    expect(onClose).toHaveBeenLastCalledWith('a');
    fireEvent.keyDown(screen.getByRole('tab', { name: /Query 2/ }), { key: 'Delete' });
    expect(onClose).toHaveBeenLastCalledWith('b');
    onClose.mockClear();
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Users' }), { key: 'Delete' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says a tab has unsaved changes', () => {
    setup();
    expect(screen.getByRole('tab', { name: /Query 2/ }).textContent).toContain('Unsaved changes');
    expect(screen.getByRole('tab', { name: /Query 1/ }).textContent).not.toContain('Unsaved changes');
  });

  it('renames on double click: Enter commits, Escape cancels, empty is ignored', () => {
    const { onRename } = setup();
    fireEvent.doubleClick(screen.getByRole('tab', { name: /Query 1/ }));
    let input = screen.getByRole('textbox', { name: 'Query 1' });
    fireEvent.change(input, { target: { value: 'Orders' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRename).toHaveBeenCalledWith('a', 'Orders');
    expect(screen.queryByRole('textbox')).toBeNull();

    fireEvent.doubleClick(screen.getByRole('tab', { name: /Query 1/ }));
    input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Nope' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onRename).toHaveBeenCalledTimes(1);

    fireEvent.doubleClick(screen.getByRole('tab', { name: /Query 1/ }));
    input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRename).toHaveBeenCalledTimes(1);
  });

  it('does not rename without onRename, and shows the add button only with onAdd', () => {
    const { onAdd } = setup({ onRename: undefined });
    fireEvent.doubleClick(screen.getByRole('tab', { name: /Query 1/ }));
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
    expect(onAdd).toHaveBeenCalled();
    cleanup();
    render(<Tabs tabs={tabs} active="a" onChange={() => {}} label="Queries" />);
    expect(screen.queryByRole('button', { name: 'New tab' })).toBeNull();
  });

  it('gives two strips with the same tab ids different DOM ids (idPrefix defaults to useId)', () => {
    cleanup();
    render(<><Tabs tabs={[{ id: 'results', label: 'R1' }]} active="results" onChange={() => {}} label="One" /><Tabs tabs={[{ id: 'results', label: 'R2' }]} active="results" onChange={() => {}} label="Two" /></>);
    const [one, two] = screen.getAllByRole('tab');
    expect(one.id).not.toBe(two.id);
    expect(one.id.endsWith('-tab-results')).toBe(true);
  });

  describe('focus', () => {
    function Harness({ onRename }: { onRename?: () => void }) {
      const [list, setList] = useState(tabs);
      const [active, setActive] = useState('b');
      return (
        <>
          <button type="button">Before</button>
          <Tabs
            tabs={list} active={active} onChange={setActive} label="Queries" idPrefix="h" onRename={onRename ?? (() => {})}
            onClose={id => { setList(l => l.filter(t => t.id !== id)); setActive('a'); }}
          />
        </>
      );
    }

    it('moves to the tab that becomes active after Delete closes the focused tab', () => {
      render(<Harness />);
      const second = screen.getByRole('tab', { name: /Query 2/ });
      second.focus();
      fireEvent.keyDown(second, { key: 'Delete' });
      expect(screen.queryByRole('tab', { name: /Query 2/ })).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: /Query 1/ }));
    });

    it('does not take the focus when the focus was outside the strip', () => {
      render(<Harness />);
      screen.getByRole('button', { name: 'Before' }).focus();
      fireEvent.click(screen.getByRole('button', { name: 'Close Query 2' }));
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Before' }));
    });

    it('returns to the tab after a rename finishes with Enter or is cancelled with Escape', () => {
      render(<Harness />);
      fireEvent.doubleClick(screen.getByRole('tab', { name: /Query 1/ }));
      let input = screen.getByRole('textbox');
      fireEvent.change(input, { target: { value: 'Orders' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: /Query 1/ }));

      fireEvent.doubleClick(screen.getByRole('tab', { name: /Query 1/ }));
      input = screen.getByRole('textbox');
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: /Query 1/ }));
    });

    it('does not pull the focus back when the rename ends because the focus went elsewhere', () => {
      render(<Harness />);
      fireEvent.doubleClick(screen.getByRole('tab', { name: /Query 1/ }));
      expect(document.activeElement).toBe(screen.getByRole('textbox'));
      const before = screen.getByRole('button', { name: 'Before' });
      act(() => before.focus());
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(document.activeElement).toBe(before);
    });
  });

  describe('rename from the keyboard and from outside', () => {
    it('F2 on a focused tab starts the rename, and only with onRename', () => {
      const { onRename } = setup();
      fireEvent.keyDown(screen.getByRole('tab', { name: /Query 1/ }), { key: 'F2' });
      const input = screen.getByRole('textbox', { name: 'Query 1' });
      fireEvent.change(input, { target: { value: 'Orders' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onRename).toHaveBeenCalledWith('a', 'Orders');
      cleanup();
      setup({ onRename: undefined });
      fireEvent.keyDown(screen.getByRole('tab', { name: /Query 1/ }), { key: 'F2' });
      expect(screen.queryByRole('textbox')).toBeNull();
    });

    it('renaming / onRenamingChange control it: the caller starts it, the strip reports the end', () => {
      const onRenamingChange = vi.fn();
      const { onRename } = setup({ renaming: 'b', onRenamingChange });
      const input = screen.getByRole('textbox', { name: 'Query 2' });
      fireEvent.change(input, { target: { value: 'Second' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onRename).toHaveBeenCalledWith('b', 'Second');
      expect(onRenamingChange).toHaveBeenLastCalledWith(null);
      // controlled: it stays open until the caller clears it
      expect(screen.getByRole('textbox', { name: 'Query 2' })).toBeTruthy();
    });

    it('reports a start (double click, F2) through onRenamingChange in controlled mode', () => {
      const onRenamingChange = vi.fn();
      setup({ renaming: null, onRenamingChange });
      fireEvent.doubleClick(screen.getByRole('tab', { name: /Query 1/ }));
      expect(onRenamingChange).toHaveBeenLastCalledWith('a');
      expect(screen.queryByRole('textbox')).toBeNull();
      fireEvent.keyDown(screen.getByRole('tab', { name: 'Users' }), { key: 'F2' });
      expect(onRenamingChange).toHaveBeenLastCalledWith('c');
    });
  });

  /** jsdom lays nothing out: give the strip and a tab the sizes of a strip that overflows. */
  function overflowing(strip: HTMLElement, scrollWidth = 500) {
    Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 100 });
    Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: scrollWidth });
  }
  const holderOf = (name: string) => screen.getByRole('tab', { name }).parentElement as HTMLElement;

  it('scrolls the selected tab into view, whole with its close button, when the selection changes', () => {
    const view = render(<Tabs idPrefix="q" tabs={tabs} active="a" onChange={() => {}} label="Queries" />);
    const strip = screen.getByRole('tablist');
    overflowing(strip);
    Object.defineProperty(holderOf('Users'), 'offsetLeft', { configurable: true, value: 300 });
    Object.defineProperty(holderOf('Users'), 'offsetWidth', { configurable: true, value: 80 });
    view.rerender(<Tabs idPrefix="q" tabs={tabs} active="c" onChange={() => {}} label="Queries" />);
    // Its right edge (380) plus a margin lines up with the strip's (100 wide)
    expect(strip.scrollLeft).toBe(288);
  });

  it('shows a fade and an arrow at the end that has more tabs, and scrolls by it', () => {
    const view = render(<Tabs idPrefix="q" tabs={tabs} active="a" onChange={() => {}} label="Queries" />);
    const strip = screen.getByRole('tablist');
    expect(screen.queryByRole('button', { name: 'Scroll the tabs to the right' })).toBeNull();
    overflowing(strip);
    const scrollBy = vi.fn();
    strip.scrollBy = scrollBy as unknown as typeof strip.scrollBy;
    view.rerender(<Tabs idPrefix="q" tabs={tabs} active="a" onChange={() => {}} label="Queries" />);
    fireEvent.scroll(strip);
    const right = screen.getByRole('button', { name: 'Scroll the tabs to the right' });
    expect(screen.queryByRole('button', { name: 'Scroll the tabs to the left' })).toBeNull();
    fireEvent.click(right);
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: expect.any(Number) }));
    strip.scrollLeft = 400;
    fireEvent.scroll(strip);
    expect(screen.getByRole('button', { name: 'Scroll the tabs to the left' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Scroll the tabs to the right' })).toBeNull();
  });
});
