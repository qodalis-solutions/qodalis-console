// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ContextMenu from './ContextMenu';
import { MENU_SEPARATOR } from './DropdownMenu';

afterEach(cleanup);

function setup(point: { x: number; y: number } | null = { x: 40, y: 60 }) {
  const onClose = vi.fn();
  const open = vi.fn();
  const del = vi.fn();
  render(
    <>
      <ContextMenu
        open={point !== null}
        point={point}
        onClose={onClose}
        label="Table actions"
        items={[
          { key: 'open', label: 'Open', onSelect: open },
          { key: 'copy', label: 'Copy name', onSelect: () => {}, disabled: true },
          MENU_SEPARATOR,
          { key: 'drop', label: 'Delete', onSelect: del, tone: 'danger' },
        ]}
      />
      <p>Outside</p>
    </>,
  );
  return { onClose, open, del };
}

describe('ContextMenu', () => {
  it('renders nothing while closed', () => {
    render(<ContextMenu open={false} point={null} onClose={() => {}} label="Actions" items={[]} />);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens a labelled menu with focus on its first enabled item, at the point', () => {
    setup();
    const menu = screen.getByRole('menu', { name: 'Table actions' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Open' }));
    expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Open', 'Copy name', 'Delete']);
    expect(menu.style.left).toBe('40px');
    expect(menu.style.top).toBe('60px');
  });

  it('moves with the arrows skipping disabled items, runs with Enter and closes', () => {
    const { onClose, del } = setup();
    const menu = screen.getByRole('menu');
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Open' }));
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(document.activeElement as HTMLElement);
    expect(del).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('jumps with type-ahead', () => {
    setup();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'd' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Delete' }));
  });

  it('closes on Escape and on a press outside, not on a press inside', () => {
    const { onClose } = setup();
    fireEvent.mouseDown(screen.getByRole('menuitem', { name: 'Open' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(screen.getByText('Outside'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('does not run a disabled item', () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy name' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the menu inside the viewport', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 200, height: 100, top: 0, left: 0, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    setup({ x: window.innerWidth - 10, y: window.innerHeight - 10 });
    const menu = screen.getByRole('menu');
    expect(parseFloat(menu.style.left)).toBe(window.innerWidth - 200 - 8);
    expect(parseFloat(menu.style.top)).toBe(window.innerHeight - 100 - 8);
    rect.mockRestore();
  });

  it('focuses the first enabled item even when the first one is disabled', () => {
    render(<ContextMenu open point={{ x: 1, y: 1 }} onClose={() => {}} label="m" items={[{ key: 'a', label: 'A', onSelect: () => {}, disabled: true }, { key: 'b', label: 'B', onSelect: () => {} }]} />);
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'B' }));
  });

  describe('focus return', () => {
    function Harness({ run = () => {} }: { run?: () => void }) {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Opener</button>
          <p>Elsewhere</p>
          <ContextMenu open={open} point={{ x: 5, y: 5 }} onClose={() => setOpen(false)} label="m" items={[{ key: 'a', label: 'Act', onSelect: run }]} />
        </>
      );
    }
    const openIt = () => {
      const opener = screen.getByRole('button', { name: 'Opener' });
      opener.focus();
      fireEvent.click(opener);
      return opener;
    };

    it('returns to the element that had the focus when it opened, on Escape', () => {
      render(<Harness />);
      const opener = openIt();
      expect(document.activeElement).toBe(screen.getByRole('menuitem'));
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(opener);
    });

    it('returns after an item ran', () => {
      const run = vi.fn();
      render(<Harness run={run} />);
      const opener = openIt();
      fireEvent.click(screen.getByRole('menuitem'));
      expect(run).toHaveBeenCalled();
      expect(document.activeElement).toBe(opener);
    });

    it('does not take the focus back on a press outside', () => {
      render(<Harness />);
      openIt();
      const other = document.body.appendChild(document.createElement('input'));
      other.focus();
      fireEvent.mouseDown(other);
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(other);
      other.remove();
    });
  });

  it('measures again only when the items really change, not for a new array of the same items', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    const make = () => [{ key: 'a', label: 'A', onSelect: () => {} }];
    const { rerender } = render(<ContextMenu open point={{ x: 1, y: 1 }} onClose={() => {}} label="m" items={make()} />);
    const before = rect.mock.calls.length;
    rerender(<ContextMenu open point={{ x: 1, y: 1 }} onClose={() => {}} label="m" items={make()} />);
    expect(rect.mock.calls.length).toBe(before);
    rerender(<ContextMenu open point={{ x: 1, y: 1 }} onClose={() => {}} label="m" items={[{ key: 'a', label: 'A longer label', onSelect: () => {} }]} />);
    expect(rect.mock.calls.length).toBeGreaterThan(before);
    rect.mockRestore();
  });
});
