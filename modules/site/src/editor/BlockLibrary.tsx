import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import type { Catalog, PageDocument } from '@qodalis/site-engine';
import type { PartSummary } from '../api';
import { useI18n } from '../i18n';
import { INPUT } from '../ui';
import { DRAG_PX, movedPast } from './canvas/geometry';
import { BlockIcon } from './blockIcons';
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
  /**
   * The site's saved blocks and shared blocks (the Saved group below the categories). A saved block is inserted as a copy, a shared block as a
   * `shared` block that shows the part; `onAdd` of the group is told the part and which of the two it is.
   */
  /**
   * "Sections of this theme": the ready sections of the site's theme, each added as a shared block of the library (`onAdd` is told the section's id; the page editor brings it in).
   * Absent: the site is on the built-in look or has no sections.
   */
  /** The names of the plugins' block packs for their groups (default: the pack id). */
  packNames?: Readonly<Record<string, string>>;
  /** The packs switched off in Settings → Plugin blocks: their blocks are greyed. */
  disabledPacks?: ReadonlySet<string>;
  themeSections?: { themeName: string; sections: Array<{ id: string; title: string }>; busyId?: string | null; onAdd: (id: string) => void };
  saved?: {
    snippets: PartSummary[];
    shared: PartSummary[];
    loading: boolean;
    failed: boolean;
    /** The part being fetched or inserted: its button is off. */
    busyId?: string | null;
    onAdd: (part: PartSummary) => void;
  };
}

/** The block types last added or dragged, most recent first (kept in this browser). */
export const RECENT_KEY = 'site.editor.library.recent';
/** The folded categories of the library (kept for the session). */
export const COLLAPSED_KEY = 'site.editor.library.collapsed';
export const RECENT_MAX = 6;

function readList(storage: () => Storage, key: string): string[] {
  try {
    const value: unknown = JSON.parse(storage().getItem(key) ?? '[]');
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}
function writeList(storage: () => Storage, key: string, list: string[]) {
  try {
    storage().setItem(key, JSON.stringify(list));
  } catch {
    // the storage is full or blocked: the list is only a convenience
  }
}

interface Entry {
  block: Catalog['blocks'][number];
  title: string;
  description: string;
  problem: 'limit' | 'not_allowed' | 'item_only' | 'pack_off' | null;
}

/** Where an arrow key goes from card `i` of section `s` (two columns per section); null at the edges. */
function neighbour(sizes: number[], s: number, i: number, key: string): [number, number] | null {
  const len = sizes[s];
  const col = i % 2;
  if (key === 'ArrowLeft') return i > 0 ? [s, i - 1] : s > 0 ? [s - 1, sizes[s - 1] - 1] : null;
  if (key === 'ArrowRight') return i + 1 < len ? [s, i + 1] : s + 1 < sizes.length ? [s + 1, 0] : null;
  if (key === 'ArrowDown') {
    if (i + 2 < len) return [s, i + 2];
    // the last row of the section: the same column of the next section; the row above a short last row: its only card
    if (Math.floor(i / 2) < Math.floor((len - 1) / 2)) return [s, len - 1];
    return s + 1 < sizes.length ? [s + 1, Math.min(col, sizes[s + 1] - 1)] : null;
  }
  if (i - 2 >= 0) return [s, i - 2];
  if (s === 0) return null;
  const above = sizes[s - 1];
  return [s - 1, Math.min(above - 1 - ((above - 1) % 2) + col, above - 1)];
}

/**
 * The block catalogue as cards in two columns, grouped by collapsible categories, with the blocks used last on top and a search
 * (`/` focuses it, Enter adds the first match, the arrow keys walk the cards). A block is disabled, with the reason as its
 * tooltip, when it cannot go where the next block goes: inside the selected container, else after the selected block, else at
 * the end of the page.
 */
export default function BlockLibrary({ catalog, doc, selectedId, onAdd, pageKind = 'page', searchRef, onDragStart, saved, themeSections, packNames, disabledPacks }: BlockLibraryProps) {
  const { t, tOr, blockTitle } = useI18n();
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(() => readList(() => localStorage, RECENT_KEY));
  const [folded, setFolded] = useState<string[]>(() => readList(() => sessionStorage, COLLAPSED_KEY));
  const [ghost, setGhost] = useState<{ type: string; x: number; y: number } | null>(null);
  const ids = useId();
  const cards = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement | null>(null);
  const press = useRef<{ type: string; x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const remember = useCallback((type: string) => {
    setRecent(prev => {
      const next = [type, ...prev.filter(x => x !== type)].slice(0, RECENT_MAX);
      writeList(() => localStorage, RECENT_KEY, next);
      return next;
    });
  }, []);
  const toggle = (category: string) =>
    setFolded(prev => {
      const next = prev.includes(category) ? prev.filter(c => c !== category) : [...prev, category];
      writeList(() => sessionStorage, COLLAPSED_KEY, next);
      return next;
    });
  const setSearch = (el: HTMLInputElement | null) => {
    search.current = el;
    if (typeof searchRef === 'function') searchRef(el);
    else if (searchRef) (searchRef as { current: HTMLInputElement | null }).current = el;
  };

  // The drag ghost follows the pointer over this window until the drop (over the page the canvas shows its own chip and the insertion line)
  const ghostType = ghost?.type;
  useEffect(() => {
    if (!ghostType) return;
    const move = (e: Event) => {
      const { clientX, clientY } = e as MouseEvent;
      setGhost(g => (g ? { ...g, x: clientX, y: clientY } : g));
    };
    const end = () => setGhost(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', end);
    };
  }, [ghostType]);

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
      remember(p.type);
      onDragStart(p.type, clientX, clientY);
      setGhost({ type: p.type, x: clientX, y: clientY });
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

  const entries = useMemo<Entry[]>(() => {
    return catalog.blocks.filter(block => pageKind === 'item' || !block.itemPageOnly).map(block => {
      const plan = addTarget(doc, catalog, selectedId, block.type, pageKind);
      const off = block.source?.kind === 'pack' && !!disabledPacks?.has(block.source.id);
      const problem = off ? ('pack_off' as const) : 'problem' in plan ? plan.problem : null;
      return { block, title: blockTitle(block.type, block.title), description: tOr(`site.block.${block.type}.description`, ''), problem };
    });
    // blockTitle and tOr are re-created every render; the language decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, doc, selectedId, pageKind, t, disabledPacks]);
  // Where each own block comes from: the theme first, then the packs by id
  const ownGroups = useMemo(() => {
    const seen = new Map<string, { key: string; kind: 'theme' | 'pack'; id: string; name?: string }>();
    // a pack's name: the one its Console module registered, else the server's (`pack.name` of the catalogue's blocks)
    for (const e of entries) if (e.block.source) seen.set(`${e.block.source.kind}:${e.block.source.id}`, { key: `own:${e.block.source.kind}:${e.block.source.id}`, ...e.block.source, name: (e.block as { pack?: { name?: string } }).pack?.name });
    return [...seen.values()].sort((a, b) => (a.kind === b.kind ? (a.id < b.id ? -1 : 1) : a.kind === 'theme' ? -1 : 1));
  }, [entries]);
  const text = query.trim().toLowerCase();
  const searching = text !== '';
  const shown = searching ? entries.filter(e => e.title.toLowerCase().includes(text) || e.block.type.toLowerCase().includes(text)) : entries;
  const recentEntries = searching ? [] : recent.map(type => entries.find(e => e.block.type === type)).filter((e): e is Entry => !!e);

  const add = (type: string) => {
    remember(type);
    onAdd(type);
  };

  // The sections as shown, in order; a search shows every section that has a match, open
  const sections = [
    ...(recentEntries.length > 0 ? [{ key: 'recent', title: t('site.canvas.library.recent'), list: recentEntries, recent: true }] : []),
    ...CATEGORIES.map(category => ({ key: category as string, title: t(`site.form.category.${category}`), list: shown.filter(e => !e.block.source && e.block.category === category), recent: false })).filter(s => s.list.length > 0),
    // The own blocks of the theme ("From the theme") and of each plugin's pack (named after the pack), after the engine's categories
    ...ownGroups.map(group => ({ key: group.key, title: group.kind === 'theme' ? t('site.library.fromTheme') : t('site.library.fromPack', { name: packNames?.[group.id] ?? group.name ?? group.id }), list: shown.filter(e => e.block.source?.kind === group.kind && e.block.source.id === group.id), recent: false })).filter(s => s.list.length > 0),
  ];
  const isOpen = (key: string) => key === 'recent' || searching || !folded.includes(key);

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = shown.find(entry => !entry.problem);
      if (first) add(first.block.type);
    } else if (e.key === 'Escape' && query) {
      e.stopPropagation();
      setQuery('');
    } else if (e.key === 'ArrowDown') {
      const first = cards.current?.querySelector<HTMLButtonElement>('[data-card]:not(:disabled)');
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  /** Arrow keys over the cards: two columns per section, the next section after the last card, disabled cards skipped. */
  const onCardKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) || !cards.current) return;
    e.preventDefault();
    const all = Array.from(cards.current.querySelectorAll<HTMLButtonElement>('[data-card]'));
    const order: string[] = [];
    const groups: HTMLButtonElement[][] = [];
    for (const c of all) {
      const key = c.dataset.section!;
      let at = order.indexOf(key);
      if (at < 0) {
        order.push(key);
        groups.push([]);
        at = order.length - 1;
      }
      groups[at].push(c);
    }
    const sizes = groups.map(g => g.length);
    const s = order.indexOf(e.currentTarget.dataset.section!);
    let at: [number, number] | null = [s, groups[s].indexOf(e.currentTarget)];
    for (;;) {
      at = neighbour(sizes, at[0], at[1], e.key);
      if (!at) {
        if (e.key === 'ArrowUp') search.current?.focus();
        return;
      }
      const target = groups[at[0]][at[1]];
      if (!target.disabled) {
        target.focus();
        return;
      }
    }
  };

  const card = (entry: Entry, section: string, inRecent: boolean) => {
    const { block, title, description, problem } = entry;
    const reason = problem ? t(`site.library.disabled.${problem}`, { name: title }) : '';
    const base = `${ids}-${section}-${block.type}`;
    return (
      <button
        key={block.type}
        type="button"
        data-card
        data-section={section}
        data-block-type={block.type}
        disabled={!!problem}
        title={problem ? reason : description || undefined}
        aria-label={inRecent ? t('site.canvas.library.recentCard', { name: title }) : undefined}
        aria-describedby={`${base}-d${problem ? ` ${base}-r` : ''}`}
        onPointerDown={e => onPress(block.type, e)}
        onKeyDown={onCardKey}
        onClick={() => {
          if (!dragged.current) add(block.type);
        }}
        className="flex min-w-0 flex-col items-start gap-1.5 rounded-lg border border-border bg-control p-2 text-left transition-colors enabled:hover:border-primary/50 enabled:hover:bg-control-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="flex w-full min-w-0 items-center gap-2">
          <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
            <BlockIcon type={block.type} />
          </span>
          <span className="min-w-0 truncate text-xs font-medium text-heading">{title}</span>
        </span>
        <span aria-hidden id={`${base}-d`} className="w-full overflow-hidden text-[11px] leading-snug text-muted [-webkit-box-orient:vertical] [-webkit-line-clamp:2] [display:-webkit-box]">{description}</span>
        {problem && <span hidden id={`${base}-r`}>{reason}</span>}
      </button>
    );
  };

  // The Saved group: the saved blocks (copied in) and the shared blocks (a `shared` block), narrowed by the search
  const sharedEntry = entries.find(e => e.block.type === 'shared');
  const sharedProblem = sharedEntry ? sharedEntry.problem : 'not_allowed';
  const savedMatch = (list: PartSummary[]) => (searching ? list.filter(p => p.name.toLowerCase().includes(text)) : list);
  const savedSnippets = saved ? savedMatch(saved.snippets) : [];
  const savedShared = saved ? savedMatch(saved.shared) : [];
  const themeSectionList = themeSections ? (searching ? themeSections.sections.filter(x => x.title.toLowerCase().includes(text)) : themeSections.sections) : [];
  const savedOpen = searching || !folded.includes('saved');
  const savedItem = (part: PartSummary, shared: boolean) => {
    const problem = shared ? sharedProblem : null;
    const reason = problem ? t(`site.library.disabled.${problem}`, { name: part.name }) : '';
    return (
      <li key={part.id}>
        <button
          type="button"
          data-saved={shared ? 'shared' : 'snippet'}
          disabled={!!problem || saved?.busyId === part.id}
          title={problem ? reason : shared ? t('site.library.saved.sharedHint') : t('site.library.saved.snippetHint')}
          aria-label={shared ? t('site.library.saved.addShared', { name: part.name }) : t('site.library.saved.addSnippet', { name: part.name })}
          onClick={() => saved?.onAdd(part)}
          className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-control p-2 text-left text-xs transition-colors enabled:hover:border-primary/50 enabled:hover:bg-control-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><BlockIcon type={shared ? 'shared' : 'section'} /></span>
          <span className="min-w-0 flex-1 truncate font-medium text-heading">{part.name}</span>
          <span className="shrink-0 text-[11px] text-muted">{shared ? t('site.design.kind.shared') : t('site.design.kind.snippet')}</span>
        </button>
      </li>
    );
  };

  return (
    <section aria-label={t('site.library.title')} className="flex min-h-0 flex-col gap-2">
      <div className="space-y-1">
        <h3 className="text-xs font-medium text-heading">{t('site.library.title')}</h3>
        <input
          ref={setSearch}
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={onSearchKey}
          placeholder={t('site.library.searchPlaceholder')}
          aria-label={t('site.library.search')}
          aria-keyshortcuts="/"
          className={INPUT}
        />
        <p className="truncate text-xs text-subtle" title={t('site.library.hint')}>{t('site.library.hint')}</p>
      </div>
      <div ref={cards} className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {shown.length === 0 && savedSnippets.length + savedShared.length + themeSectionList.length === 0 && <p role="status" className="text-xs text-subtle">{t('site.library.noMatch')}</p>}
        {sections.map(section => {
          const open = isOpen(section.key);
          const panel = `${ids}-${section.key}-panel`;
          return (
            <div key={section.key} role="group" aria-label={section.title}>
              {section.recent ? (
                <h4 className="mb-1 px-1 text-[11px] font-medium uppercase tracking-wide text-subtle">{section.title}</h4>
              ) : (
                <h4 className="mb-1">
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={panel}
                    onClick={() => !searching && toggle(section.key)}
                    className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[11px] font-medium uppercase tracking-wide text-subtle hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span aria-hidden className={`inline-block text-[9px] transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}>▶</span>
                    <span className="flex-1">{section.title}</span>
                    <span data-count className="rounded-full bg-control px-1.5 text-[10px] normal-case tracking-normal text-muted">{section.list.length}</span>
                  </button>
                </h4>
              )}
              <div id={panel} hidden={!open} className="grid grid-cols-2 gap-1.5">
                {open && section.list.map(entry => card(entry, section.key, section.recent))}
              </div>
            </div>
          );
        })}
        {themeSections && themeSectionList.length > 0 && (
          <div role="group" aria-label={t('site.library.themeSections', { name: themeSections.themeName })} data-testid="library-theme-sections">
            <h4 className="mb-1 px-1 text-[11px] font-medium uppercase tracking-wide text-subtle">{t('site.library.themeSections', { name: themeSections.themeName })}</h4>
            <ul className="space-y-1.5">
              {themeSectionList.map(section => (
                <li key={section.id}>
                  <button
                    type="button"
                    data-theme-section={section.id}
                    disabled={themeSections.busyId === section.id || !!sharedProblem}
                    title={sharedProblem ? t(`site.library.disabled.${sharedProblem}`, { name: section.title }) : t('site.library.themeSectionHint')}
                    aria-label={t('site.library.addThemeSection', { name: section.title })}
                    onClick={() => themeSections.onAdd(section.id)}
                    className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-control p-2 text-left text-xs transition-colors enabled:hover:border-primary/50 enabled:hover:bg-control-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><BlockIcon type="section" /></span>
                    <span className="min-w-0 flex-1 truncate font-medium text-heading">{section.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {saved && !(searching && savedSnippets.length + savedShared.length === 0) && (
          <div role="group" aria-label={t('site.library.saved.title')} data-testid="library-saved">
            <h4 className="mb-1">
              <button
                type="button"
                aria-expanded={savedOpen}
                aria-controls={`${ids}-saved-panel`}
                onClick={() => !searching && toggle('saved')}
                className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[11px] font-medium uppercase tracking-wide text-subtle hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span aria-hidden className={`inline-block text-[9px] transition-transform motion-reduce:transition-none ${savedOpen ? 'rotate-90' : ''}`}>▶</span>
                <span className="flex-1">{t('site.library.saved.title')}</span>
                <span data-count className="rounded-full bg-control px-1.5 text-[10px] normal-case tracking-normal text-muted">{savedSnippets.length + savedShared.length}</span>
              </button>
            </h4>
            <div id={`${ids}-saved-panel`} hidden={!savedOpen} className="space-y-1.5">
              {savedOpen && (saved.loading && savedSnippets.length + savedShared.length === 0 ? (
                <p role="status" className="text-xs text-subtle">{t('site.library.saved.loading')}</p>
              ) : saved.failed ? (
                <p role="alert" className="text-xs text-error">{t('site.library.saved.failed')}</p>
              ) : savedSnippets.length + savedShared.length === 0 ? (
                <p role="status" className="text-xs text-subtle">{t('site.library.saved.empty')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {savedSnippets.map(p => savedItem(p, false))}
                  {savedShared.map(p => savedItem(p, true))}
                </ul>
              ))}
            </div>
          </div>
        )}
      </div>
      {ghost && (
        <div
          aria-hidden
          data-testid="library-ghost"
          className="pointer-events-none fixed z-50 flex items-center gap-2 rounded-lg border border-primary bg-surface-solid px-2 py-1 text-xs font-medium text-heading shadow-lg"
          style={{ left: ghost.x + 12, top: ghost.y + 12 }}
        >
          <BlockIcon type={ghost.type} className="text-primary" />
          {entries.find(e => e.block.type === ghost.type)?.title ?? ghost.type}
        </div>
      )}
    </section>
  );
}
