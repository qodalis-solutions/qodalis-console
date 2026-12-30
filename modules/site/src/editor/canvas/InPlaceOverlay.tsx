import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import { scaleRect, type Rect } from './geometry';
import type { ActiveEdit, EditCounter, Floating } from './useInPlaceEdit';

interface Props {
  active: ActiveEdit | null;
  counter: EditCounter | null;
  floating: Floating | null;
  /** The editable text the pointer is over. */
  hoverEl: Element | null;
  scale: number;
  /** Changes with every measurement of the page. */
  tick: number;
}

const rectOf = (el: Element | null | undefined, scale: number): Rect | null => {
  if (!el || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  return scaleRect({ left: r.left, top: r.top, width: r.width, height: r.height }, scale);
};

/**
 * What the canvas draws over the page for in-place editing (in the parent, never in the page): the dotted underline of editable text
 * under the pointer, the frame, the hint and the limit counter of the text being edited, and a short message next to an element
 * (a part that is edited elsewhere, a required text that was left empty).
 */
export default function InPlaceOverlay({ active, counter, floating, hoverEl, scale, tick }: Props) {
  const { t } = useI18n();
  /* eslint-disable react-hooks/exhaustive-deps */
  const editRect = useMemo(() => rectOf(active?.el, scale), [active, counter, scale, tick]);
  const hoverRect = useMemo(() => (active ? null : rectOf(hoverEl, scale)), [active, hoverEl, scale, tick]);
  const floatRect = useMemo(() => rectOf(floating?.el, scale), [floating, scale, tick]);
  /* eslint-enable react-hooks/exhaustive-deps */
  return (
    <>
      {hoverRect && <div data-testid="canvas-field-hover" style={{ position: 'absolute', left: hoverRect.left, top: hoverRect.top, width: hoverRect.width, height: hoverRect.height }} className="border-b-2 border-dotted border-primary" />}
      {active && editRect && (
        <>
          <div data-testid="canvas-editing" style={{ position: 'absolute', left: editRect.left - 2, top: editRect.top - 2, width: editRect.width + 4, height: editRect.height + 4 }} className="rounded-sm border border-dotted border-primary" />
          <div data-testid="canvas-editing-hint" style={{ position: 'absolute', left: editRect.left, top: Math.max(0, editRect.top - 22) }} className="rounded bg-primary px-1.5 text-[11px] leading-5 text-on-primary">
            {t(active.multiline ? 'site.canvas.inplace.editingMulti' : 'site.canvas.inplace.editing', { name: active.label })}
          </div>
        </>
      )}
      {active && (
        <div
          role="status"
          aria-live="polite"
          data-testid="canvas-count"
          style={editRect && counter?.show ? { position: 'absolute', left: Math.max(0, editRect.left + editRect.width - 60), top: editRect.top + editRect.height + 4 } : undefined}
          className={counter?.show ? 'rounded border border-border bg-popover px-1.5 text-[11px] leading-5 text-heading shadow' : 'sr-only'}
        >
          {counter?.show ? t('site.canvas.inplace.count', { length: counter.length, max: counter.max }) : ''}
        </div>
      )}
      {floating && floatRect && (
        <div role="status" aria-disabled="true" data-testid="canvas-inplace-float" style={{ position: 'absolute', left: floatRect.left, top: floatRect.top + floatRect.height + 4 }} className="cursor-not-allowed rounded border border-border bg-popover px-2 text-[11px] leading-5 text-muted opacity-90 shadow">
          {floating.text}
        </div>
      )}
    </>
  );
}
