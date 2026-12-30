import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import type { Catalog, PageDocument } from '@qodalis/site-engine';
import { useI18n } from '../i18n';
import { INPUT } from '../ui';
import { DRAG_PX, movedPast } from './canvas/geometry';
import { CATEGORIES, addTarget } from './outlineModel';

export interface BlockLibraryProps {
  catalog: Catalog;
  doc: PageDocument;
  selectedId: string | null;
  /** Adds a block of this type where `addTarget` says. */
  onAdd: (type: string) => void;
  /** The page's kind: the blocks that only exist on item pages (`data-text`, `data-image`) are not offered on an ordinary page. */
  pageKind?: 'page' | 'item';
  searchRef?: Ref<HTMLInputElement>;
  /** A block is dragged out of the list (after 4 px): the canvas takes the drag over, `x` and `y` are the pointer in the window. */
  onDragStart?: (type: string, x: number, y: number) => void;
}

/**
 * The block catalogue, grouped by category, with a search (`/` focuses it, Enter adds the first match). A block is disabled, with
 * the reason in its title, when it cannot go where the next block goes: inside the selected container, else after the selected
 * block, else at the end of the page.
 */
export default function BlockLibrary({ catalog, doc, selectedId, onAdd, pageKind = 'page', searchRef, onDragStart }: BlockLibraryProps) {
  const { t, blockTitle } = useI18n();
  const [query, setQuery] = useState('');
  const press = useRef<{ type: string; x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  /** A press on a block: past a few pixels of movement it is a drag onto the page, not a click. */
  const onPress = (type: string, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!onDragStart || e.button !== 0) return;
    press.current = { type, x: e.clientX, y: e.clientY };
    stop.current?.();
    const move = (event: Event) => {
      const p = press.current;
      const { clientX, clientY } = event as MouseEvent;
      if (!p || !movedPast(clientX - p.x, clientY - p.y, DRAG_PX)) return;
      press.current = null;
      dragged.current = true;
      setTimeout(() => {
        dragged.current = false;
      }, 0);
      stop.current?.();
      onDragStart(p.type, clientX, clientY);
    };
    const up = () => {
      press.current = null;
      stop.current?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    stop.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      stop.current = null;
    };
  };

  const entries = useMemo(() => {
    return catalog.blocks.filter(block => pageKind === 'item' || !block.itemPageOnly).map(block => {
      const plan = addTarget(doc, catalog, selectedId, block.type, pageKind);
      const problem = 'problem' in plan ? plan.problem : null;
      return { block, title: blockTitle(block.type, block.title), problem };
    });
    // blockTitle is re-created every render; the language decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, doc, selectedId, pageKind, t]);
  const text = query.trim().toLowerCase();
  const shown = text ? entries.filter(e => e.title.toLowerCase().includes(text) || e.block.type.toLowerCase().includes(text)) : entries;

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = shown.find(entry => !entry.problem);
      if (first) onAdd(first.block.type);
    } else if (e.key === 'Escape' && query) {
      e.stopPropagation();
      setQuery('');
    }
  };

  return (
    <section aria-label={t('site.library.title')} className="flex min-h-0 flex-col gap-2">
      <div className="space-y-1">
        <h3 className="text-xs font-medium text-heading">{t('site.library.title')}</h3>
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('site.library.searchPlaceholder')}
          aria-label={t('site.library.search')}
          aria-keyshortcuts="/"
          className={INPUT}
        />
        <p className="text-xs text-subtle">{t('site.library.hint')}</p>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {shown.length === 0 && <p role="status" className="text-xs text-subtle">{t('site.library.noMatch')}</p>}
        {CATEGORIES.map(category => {
          const list = shown.filter(e => e.block.category === category);
          if (list.length === 0) return null;
          return (
            <div key={category} role="group" aria-label={t(`site.form.category.${category}`)}>
              <h4 className="mb-1 text-[11px] font-medium uppercase tracking-wide text-subtle">{t(`site.form.category.${category}`)}</h4>
              <div className="grid grid-cols-2 gap-1">
                {list.map(({ block, title, problem }) => (
                  <button
                    key={block.type}
                    type="button"
                    disabled={!!problem}
                    title={problem ? t(`site.library.disabled.${problem}`, { name: title }) : undefined}
                    onPointerDown={e => onPress(block.type, e)}
                    onClick={() => {
                      if (!dragged.current) onAdd(block.type);
                    }}
                    className="truncate rounded-lg border border-border bg-control px-2 py-1.5 text-left text-xs text-text transition-colors enabled:hover:bg-control-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {title}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
