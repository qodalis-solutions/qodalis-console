import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Catalog, PageDocument } from '@qodalis/site-engine';
import { useI18n } from '../../i18n';
import { INPUT } from '../../ui';
import { pickerGroups, type PickerEntry } from './canvasModel';
import type { Point } from './geometry';

export interface BlockPickerProps {
  doc: PageDocument;
  catalog: Catalog;
  /** The list the block goes into (null: the page). */
  parentId: string | null;
  pageKind: 'page' | 'item';
  /** Where the popover opens, in the window's coordinates. */
  anchor: Point;
  onChoose: (type: string) => void;
  onClose: () => void;
}

const WIDTH = 360;
const HEIGHT = 420;
const EDGE = 8;

/**
 * The block picker: a popover with a search box and the blocks of the catalogue by category, each with a short description (and a slot
 * for a thumbnail). A block that cannot go in that place is disabled, with the reason as its title. Arrows move, Enter adds, Escape closes.
 */
export default function BlockPicker({ doc, catalog, parentId, pageKind, anchor, onChoose, onClose }: BlockPickerProps) {
  const { t, tOr, blockTitle } = useI18n();
  const id = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number }>({ left: anchor.x, top: anchor.y });

  const groups = useMemo(
    () => pickerGroups(doc, catalog, parentId, pageKind, query, { title: blockTitle, description: type => tOr(`site.block.${type}.description`, '') }),
    // blockTitle and tOr are re-created every render; the language decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, catalog, parentId, pageKind, query, t],
  );
  const flat = useMemo(() => groups.flatMap(g => g.entries), [groups]);
  const enabled = useMemo(() => flat.map((e, i) => (e.problem ? -1 : i)).filter(i => i >= 0), [flat]);
  // the active entry is an enabled one (or none)
  const current = enabled.includes(active) ? active : (enabled[0] ?? -1);

  useLayoutEffect(() => {
    const w = panel.current?.offsetWidth || WIDTH;
    const h = panel.current?.offsetHeight || HEIGHT;
    setPlace({
      left: Math.max(EDGE, Math.min(anchor.x, window.innerWidth - w - EDGE)),
      top: Math.max(EDGE, Math.min(anchor.y, window.innerHeight - h - EDGE)),
    });
  }, [anchor.x, anchor.y]);
  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    const down = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [onClose]);
  useEffect(() => {
    document.getElementById(`${id}-${current}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [id, current]);

  const move = (delta: number) => {
    if (enabled.length === 0) return;
    const at = enabled.indexOf(current);
    setActive(enabled[(at + delta + enabled.length) % enabled.length]);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const entry = flat[current];
      if (entry) onChoose(entry.type);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  const option = (entry: PickerEntry) => {
    const at = flat.indexOf(entry);
    const reason = entry.problem ? t(`site.library.disabled.${entry.problem}`, { name: entry.title }) : undefined;
    return (
      <button
        key={entry.type}
        id={`${id}-${at}`}
        type="button"
        role="option"
        tabIndex={-1}
        aria-selected={at === current}
        aria-disabled={!!entry.problem}
        data-type={entry.type}
        title={reason}
        onMouseEnter={() => !entry.problem && setActive(at)}
        onClick={() => {
          if (!entry.problem) onChoose(entry.type);
        }}
        className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs ${at === current ? 'bg-primary/10' : ''} ${entry.problem ? 'cursor-not-allowed opacity-50' : 'hover:bg-control-hover'}`}
      >
        <span data-slot="thumbnail" aria-hidden className="h-8 w-12 shrink-0 rounded border border-border bg-control" />
        <span className="min-w-0">
          <span className="block font-medium text-heading">{entry.title}</span>
          {entry.description && <span className="block text-muted">{entry.description}</span>}
          {reason && <span className="block text-subtle">{reason}</span>}
        </span>
      </button>
    );
  };

  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-label={t('site.canvas.picker.title')}
      data-canvas-popup=""
      onKeyDown={onKeyDown}
      style={{ position: 'fixed', left: place.left, top: place.top, width: WIDTH, maxHeight: HEIGHT, zIndex: 60 }}
      className="flex flex-col gap-2 rounded-xl border border-border bg-popover p-2 shadow-xl"
    >
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-expanded="true"
        aria-controls={`${id}-list`}
        aria-activedescendant={current >= 0 ? `${id}-${current}` : undefined}
        aria-label={t('site.canvas.picker.search')}
        placeholder={t('site.canvas.picker.placeholder')}
        value={query}
        onChange={e => setQuery(e.target.value)}
        className={INPUT}
      />
      <div id={`${id}-list`} role="listbox" aria-label={t('site.canvas.picker.title')} className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {groups.length === 0 && <p role="status" className="px-1 text-xs text-subtle">{t('site.canvas.picker.none')}</p>}
        {groups.map(group => (
          <div key={group.category} role="group" aria-label={t(`site.form.category.${group.category}`)}>
            <h4 className="mb-1 px-1 text-[11px] font-medium uppercase tracking-wide text-subtle">{t(`site.form.category.${group.category}`)}</h4>
            {group.entries.map(option)}
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}
