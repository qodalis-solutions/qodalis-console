// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import SplitPane from './SplitPane';
import { stubPointerEvents } from './pointerTestUtils';

afterEach(cleanup);
stubPointerEvents();

function setup(extra: Partial<React.ComponentProps<typeof SplitPane>> = {}) {
  const onSize = vi.fn();
  const onCollapse = vi.fn();
  render(
    <SplitPane direction="horizontal" size={200} onSize={onSize} min={100} max={400} onCollapse={onCollapse} label="Sidebar width" {...extra}>
      <p>First</p>
      <p>Second</p>
    </SplitPane>,
  );
  return { onSize, onCollapse, separator: screen.getByRole('separator', { name: 'Sidebar width' }) };
}

// jsdom has no pointer capture
function stubCapture(el: HTMLElement) {
  el.setPointerCapture = vi.fn();
  el.releasePointerCapture = vi.fn();
  el.hasPointerCapture = () => true;
}

describe('SplitPane', () => {
  it('renders both panes and a focusable separator with its values', () => {
    const { separator } = setup();
    expect(screen.getByText('First')).toBeTruthy();
    expect(screen.getByText('Second')).toBeTruthy();
    expect(separator.tabIndex).toBe(0);
    expect(separator.getAttribute('aria-orientation')).toBe('vertical');
    expect(separator.getAttribute('aria-valuenow')).toBe('200');
    expect(separator.getAttribute('aria-valuemin')).toBe('100');
    expect(separator.getAttribute('aria-valuemax')).toBe('400');
  });

  it('is a horizontal separator when the panes are stacked', () => {
    const { separator } = setup({ direction: 'vertical' });
    expect(separator.getAttribute('aria-orientation')).toBe('horizontal');
  });

  it('moves 16px with the arrows, to the ends with Home and End, clamped', () => {
    const { onSize, separator } = setup();
    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    expect(onSize).toHaveBeenLastCalledWith(216);
    fireEvent.keyDown(separator, { key: 'ArrowLeft' });
    expect(onSize).toHaveBeenLastCalledWith(184);
    fireEvent.keyDown(separator, { key: 'Home' });
    expect(onSize).toHaveBeenLastCalledWith(100);
    fireEvent.keyDown(separator, { key: 'End' });
    expect(onSize).toHaveBeenLastCalledWith(400);
  });

  it('uses Up and Down when stacked', () => {
    const { onSize, separator } = setup({ direction: 'vertical', size: 110 });
    fireEvent.keyDown(separator, { key: 'ArrowDown' });
    expect(onSize).toHaveBeenLastCalledWith(126);
    fireEvent.keyDown(separator, { key: 'ArrowUp' });
    expect(onSize).toHaveBeenLastCalledWith(100);
  });

  it('drags with the pointer and clamps to the limits', () => {
    const { onSize, separator } = setup();
    stubCapture(separator);
    fireEvent.pointerDown(separator, { pointerId: 1, clientX: 200, clientY: 0 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 260, clientY: 0 });
    expect(onSize).toHaveBeenLastCalledWith(260);
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 900, clientY: 0 });
    expect(onSize).toHaveBeenLastCalledWith(400);
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 5, clientY: 0 });
    expect(onSize).toHaveBeenLastCalledWith(100);
    fireEvent.pointerUp(separator, { pointerId: 1 });
    onSize.mockClear();
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 300, clientY: 0 });
    expect(onSize).not.toHaveBeenCalled();
  });

  it('drags vertically with the Y axis', () => {
    const { onSize, separator } = setup({ direction: 'vertical' });
    stubCapture(separator);
    fireEvent.pointerDown(separator, { pointerId: 1, clientX: 0, clientY: 200 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 50, clientY: 230 });
    expect(onSize).toHaveBeenLastCalledWith(230);
  });

  it('collapses with Enter: the first pane is hidden, not unmounted, and the separator stays', () => {
    const { onCollapse, separator } = setup();
    fireEvent.keyDown(separator, { key: 'Enter' });
    expect(onCollapse).toHaveBeenCalledWith(true);
    cleanup();
    const again = vi.fn();
    render(
      <SplitPane direction="horizontal" size={200} onSize={() => {}} min={100} max={400} collapsed onCollapse={again} label="Sidebar width">
        <p>First</p>
        <p>Second</p>
      </SplitPane>,
    );
    expect(screen.getByText('First', { selector: 'p' }).parentElement?.hidden).toBe(true);
    const separator2 = screen.getByRole('separator', { name: 'Sidebar width' });
    expect(separator2.getAttribute('aria-valuenow')).toBe('0');
    fireEvent.keyDown(separator2, { key: 'Enter' });
    expect(again).toHaveBeenCalledWith(false);
  });

  it('maximized: one pane takes the whole space, the other and the separator are hidden but stay mounted', () => {
    const view = (maximized: 'first' | 'second' | null) => (
      <SplitPane direction="vertical" size={200} onSize={() => {}} min={100} max={400} maximized={maximized} label="Height">
        <p>First</p>
        <p>Second</p>
      </SplitPane>
    );
    const { rerender, container } = render(view('first'));
    const separator = () => container.querySelector<HTMLElement>('[role="separator"]')!;
    const first = () => screen.getByText('First', { selector: 'p', exact: true }).parentElement!;
    const second = () => screen.getByText('Second', { selector: 'p', exact: true }).parentElement!;
    expect(first().hidden).toBe(false);
    expect(first().style.height).toBe('');
    expect(first().className).toContain('flex-1');
    expect(second().hidden).toBe(true);
    expect(separator().hidden).toBe(true);
    const mountedSecond = second().firstElementChild;
    rerender(view('second'));
    expect(first().hidden).toBe(true);
    expect(second().hidden).toBe(false);
    expect(second().firstElementChild).toBe(mountedSecond);
    rerender(view(null));
    expect(first().hidden).toBe(false);
    expect(first().style.height).toBe('200px');
    expect(separator().hidden).toBe(false);
  });

  it('ignores Enter without onCollapse', () => {
    const { separator } = setup({ onCollapse: undefined });
    fireEvent.keyDown(separator, { key: 'Enter' });
    expect(separator.getAttribute('aria-valuenow')).toBe('200');
  });

  it('stops dragging when the pointer capture is lost, so a later hover does not resize', () => {
    const { onSize, separator } = setup();
    stubCapture(separator);
    fireEvent.pointerDown(separator, { pointerId: 1, clientX: 200 });
    fireEvent(separator, new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1 }));
    onSize.mockClear();
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 300 });
    expect(onSize).not.toHaveBeenCalled();
  });

  it('expands instead of resizing invisibly while collapsed (arrows and drags)', () => {
    const onSize = vi.fn();
    const onCollapse = vi.fn();
    render(
      <SplitPane direction="horizontal" size={200} onSize={onSize} min={100} max={400} collapsed onCollapse={onCollapse} label="W">
        <p>First</p>
        <p>Second</p>
      </SplitPane>,
    );
    const separator = screen.getByRole('separator', { name: 'W' });
    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    expect(onCollapse).toHaveBeenLastCalledWith(false);
    expect(onSize).toHaveBeenLastCalledWith(216);
  });

  it('asks to expand once while a drag moves, not at every pointer move', () => {
    const onCollapse = vi.fn();
    render(
      <SplitPane direction="horizontal" size={200} onSize={vi.fn()} min={100} max={400} collapsed onCollapse={onCollapse} label="W">
        <p>First</p>
        <p>Second</p>
      </SplitPane>,
    );
    const separator = screen.getByRole('separator', { name: 'W' });
    stubCapture(separator);
    fireEvent.pointerDown(separator, { pointerId: 1, clientX: 0 });
    for (const x of [10, 20, 30, 40]) fireEvent.pointerMove(separator, { pointerId: 1, clientX: x });
    expect(onCollapse).toHaveBeenCalledTimes(1);
    expect(onCollapse).toHaveBeenCalledWith(false);
  });

  it('clamps the size it renders to [min, max] (a stored size larger than a later max)', () => {
    const { separator } = setup({ size: 900 });
    expect(separator.getAttribute('aria-valuenow')).toBe('400');
    expect((screen.getByText('First').parentElement as HTMLElement).style.width).toBe('400px');
  });
});
