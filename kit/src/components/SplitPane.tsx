import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

export interface SplitPaneProps {
  /** `horizontal`: the panes sit side by side; `vertical`: one above the other. */
  direction: 'horizontal' | 'vertical';
  /** The size of the first pane in pixels (width, or height when vertical); the caller keeps it. */
  size: number;
  onSize: (size: number) => void;
  min: number;
  max: number;
  /** The first pane is hidden (kept mounted) and the separator stays. */
  collapsed?: boolean;
  /**
   * One pane takes the whole space and the other is hidden (both stay mounted); the separator is hidden too. `second`:
   * the first pane is hidden; `first`: the second is.
   */
  maximized?: 'first' | 'second' | null;
  /** Enter on the separator asks to collapse (`true`) or restore (`false`) the first pane. */
  onCollapse?: (collapsed: boolean) => void;
  /** Accessible name of the separator. */
  label: string;
  children: [ReactNode, ReactNode];
}

const STEP = 16;

/**
 * Two panes with a draggable separator (`role="separator"`, focusable). Drag it with a pointer, or use the arrows
 * (16px), Home and End from the keyboard; Enter collapses the first pane when `onCollapse` is given. The size is
 * controlled by the caller, so it can be stored; `onSize` is called clamped to `[min, max]`, and the size shown is clamped
 * too (a stored size larger than a later `max`). Resizing while collapsed expands the pane (`onCollapse(false)`) first.
 */
export default function SplitPane({ direction, size, onSize, min, max, collapsed = false, maximized = null, onCollapse, label, children }: SplitPaneProps) {
  const horizontal = direction === 'horizontal';
  const drag = useRef<{ pointer: number; start: number; origin: number } | null>(null);
  const clamp = (value: number) => Math.min(max, Math.max(min, value));
  const shown = clamp(size);

  // A resize of a collapsed pane would change a size nobody sees: it expands instead
  const expanding = useRef(false);
  useEffect(() => {
    if (!collapsed) expanding.current = false;
  }, [collapsed]);
  function resize(next: number) {
    // Asked once, not at every pointer move while the pane is still shown collapsed
    if (collapsed && !expanding.current) {
      expanding.current = true;
      onCollapse?.(false);
    }
    onSize(clamp(next));
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    drag.current = { pointer: e.pointerId, start: horizontal ? e.clientX : e.clientY, origin: shown };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    resize(d.origin + (horizontal ? e.clientX : e.clientY) - d.start);
  }

  function endDrag(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer !== e.pointerId) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const grow = horizontal ? 'ArrowRight' : 'ArrowDown';
    const shrink = horizontal ? 'ArrowLeft' : 'ArrowUp';
    if (e.key === 'Enter' && onCollapse) onCollapse(!collapsed);
    else if (e.key === grow) resize(shown + STEP);
    else if (e.key === shrink) resize(shown - STEP);
    else if (e.key === 'Home') resize(min);
    else if (e.key === 'End') resize(max);
    else return;
    e.preventDefault();
  }

  const firstHidden = collapsed || maximized === 'second';
  const secondHidden = maximized === 'first';
  return (
    <div className={`flex min-h-0 min-w-0 w-full h-full ${horizontal ? 'flex-row' : 'flex-col'}`}>
      <div
        hidden={firstHidden}
        style={firstHidden ? { display: 'none' } : maximized === 'first' ? undefined : horizontal ? { width: shown } : { height: shown }}
        className={`min-w-0 min-h-0 overflow-auto ${maximized === 'first' ? 'flex-1' : 'shrink-0'}`}
      >
        {children[0]}
      </div>
      <div
        hidden={!!maximized}
        role="separator"
        aria-label={label}
        aria-orientation={horizontal ? 'vertical' : 'horizontal'}
        aria-valuenow={collapsed ? 0 : shown}
        aria-valuemin={collapsed ? 0 : min}
        aria-valuemax={max}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={onKeyDown}
        className={`shrink-0 touch-none bg-border hover:bg-primary focus-visible:bg-primary focus-visible:outline-none transition-colors ${
          horizontal ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize'
        } ${maximized ? 'hidden' : ''}`}
      />
      <div hidden={secondHidden} className={`flex-1 min-w-0 min-h-0 overflow-auto ${secondHidden ? 'hidden' : ''}`}>{children[1]}</div>
    </div>
  );
}
