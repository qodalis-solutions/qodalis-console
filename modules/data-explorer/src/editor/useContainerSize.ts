import { useEffect, useState, type RefObject } from 'react';

/** The size of the element in pixels, kept up to date with a ResizeObserver (0 until it is measured, and where there is no observer). */
export function useContainerSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = (width: number, height: number) => setSize(prev => (prev.width === width && prev.height === height ? prev : { width, height }));
    set(el.clientWidth, el.clientHeight);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(entries => {
      const rect = entries[entries.length - 1]?.contentRect;
      set(rect?.width ?? el.clientWidth, rect?.height ?? el.clientHeight);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
