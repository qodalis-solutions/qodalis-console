import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { normalizeDocument, type BlockNode, type Catalog, type PageContext, type PageDocument, type Refs, type ValidationError } from '@qodalis/site-engine';
import type { Page, RevisionSnapshot } from '../api';
import { clearClipboard, copyBlocks, pasteBlocks, readClipboard } from './clipboard';
import { draftErrors, draftOf, hasDraftErrors, slugFromTitle, toInput, type DraftErrors, type PageDraft } from './draft';
import { createHistory, isDirty, push, redo as redoHistory, undo as undoHistory, type History } from './history';
import { useI18n } from '../i18n';
import { blockIdsWithErrors, blockIssues, fieldErrors, groupByBlock, issueText, pageIssues, styleErrors } from './issues';
import {
  addBlock, duplicateBlock, findBlock, flatten, moveBy as moveByModel, nestBlock, nextSelectionAfterRemove, removeBlock, setHidden, setStyle, toggleHide as toggleHideModel, unnestBlock,
  updateSettings, type Device, type FlatRow, type Target,
} from './model';
import type { Layer } from './styleModel';
import { addTarget, applyDrop, pasteTarget, type DropPlan } from './outlineModel';
import { seoProblems } from './pageFormModel';
import { convertToSharedDoc } from './partsModel';

/** Validation runs this long after the last edit, off the keystroke path. */
export const VALIDATE_MS = 150;

export interface EditorOptions {
  page: Page;
  catalog: Catalog;
  /** What the pickers list (undefined while it loads: references are not checked then). */
  refs?: Refs;
  /** The home page has no slug. */
  home: boolean;
  readOnly: boolean;
  /** What the engine checks the document against instead of the page's kind (the part editor: `{ part: 'header' }`...). */
  context?: PageContext;
  /** The catalogue the document is validated with, when the one that is edited with is another (the part editor hides blocks it cannot hold). */
  validationCatalog?: Catalog;
}

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** The slug that is saved: a draft page that was never published may leave it empty, it is then made from the title. */
export function effectiveSlug(draft: PageDraft, home: boolean, neverPublished: boolean): string {
  if (home) return '';
  if (draft.slug === '' && neverPublished) return slugFromTitle(draft.title);
  return draft.slug;
}

/**
 * The state of one page being edited: the draft with its undo history, the selection, validation (debounced), the block
 * operations (every one goes through the pure model and the history) and the clipboard.
 */
export function useEditor({ page: initialPage, catalog, refs, home, readOnly, context, validationCatalog }: EditorOptions) {
  const { t } = useI18n();
  const [page, setPage] = useState(initialPage);
  // What the engine needs to know about the page (an item page has blocks and tokens of its collection)
  const pageContext = useMemo<PageContext>(() => context ?? { kind: page.kind ?? 'page', itemCollection: page.itemCollection ?? null }, [context, page.kind, page.itemCollection]);
  const wording = useMemo(() => issueText(t as unknown as (key: string) => string), [t]);
  const [history, setHistory] = useState<History<PageDraft>>(() => createHistory(draftOf(initialPage)));
  const hRef = useRef(history);
  const readOnlyRef = useRef(readOnly);
  useEffect(() => {
    readOnlyRef.current = readOnly;
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selRef = useRef<string | null>(null);
  const [selectedFrom, setSelectedFrom] = useState<'outline' | 'preview'>('outline');
  const neverPublished = page.state === 'draft' && page.publishedRevision === null;

  const apply = useCallback((fn: (h: History<PageDraft>) => History<PageDraft>) => {
    const next = fn(hRef.current);
    if (next === hRef.current) return;
    hRef.current = next;
    setHistory(next);
  }, []);

  const draft = history.present;
  const doc = draft.document;
  const dirty = useMemo(() => isDirty(history), [history]);

  const select = useCallback((id: string | null, from: 'outline' | 'preview' = 'outline') => {
    selRef.current = id;
    setSelectedId(id);
    setSelectedFrom(from);
  }, []);
  // A block that is gone (undo, delete, load) is no longer selected
  const current = useMemo(() => (selectedId && findBlock(doc, selectedId) ? selectedId : null), [doc, selectedId]);

  // What the server refused (until the next edit is validated)
  const [serverDoc, setServerDoc] = useState<ValidationError[]>([]);
  // The draft the server's errors were about: the debounced check below must not wipe them while the draft is still that one (a save can be answered before the check of the same edit has run)
  const refusedDraft = useRef<PageDraft | null>(null);
  const showServerDoc = useCallback((list: ValidationError[]) => {
    refusedDraft.current = hRef.current.present;
    setServerDoc(list);
  }, []);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});

  // --- Validation, debounced
  const compute = useCallback(
    (d: PageDraft): DraftErrors => draftErrors({ ...d, slug: effectiveSlug(d, home, neverPublished) }, validationCatalog ?? catalog, refs, { home, page: pageContext }),
    [catalog, validationCatalog, refs, home, neverPublished, pageContext],
  );
  const [errors, setErrors] = useState<DraftErrors>(() => compute(draft));
  const checked = useRef({ draft, refs, catalog });
  useEffect(() => {
    if (checked.current.draft === draft && checked.current.refs === refs && checked.current.catalog === catalog) return;
    const timer = setTimeout(() => {
      checked.current = { draft, refs, catalog };
      setErrors(compute(draft));
      setServerDoc(list => (list.length && refusedDraft.current !== draft ? [] : list));
    }, VALIDATE_MS);
    return () => clearTimeout(timer);
  }, [draft, refs, catalog, compute]);

  const docErrors = useMemo(() => {
    if (serverDoc.length === 0) return errors.document;
    const seen = new Set(errors.document.map(e => `${e.path}|${e.code}`));
    return [...errors.document, ...serverDoc.filter(e => !seen.has(`${e.path}|${e.code}`))];
  }, [errors.document, serverDoc]);
  const grouped = useMemo(() => groupByBlock(docErrors), [docErrors]);
  const errored = useMemo(() => blockIdsWithErrors(docErrors), [docErrors]);
  const selectedErrors = useMemo(() => (current ? fieldErrors(grouped.get(current) ?? [], current, wording) : new Map<string, string>()), [grouped, current, wording]);
  /** The messages of the selected block's `style` by path below it (`base.paddingTop`; `''` for the style itself). */
  const selectedStyleErrors = useMemo(() => (current ? styleErrors(grouped.get(current) ?? [], current, wording) : new Map<string, string>()), [grouped, current, wording]);
  /** Problems of the selected block itself (an item block on an ordinary page, ...). */
  const selectedIssues = useMemo(() => (current ? blockIssues(grouped.get(current) ?? [], current, wording) : []), [grouped, current, wording]);
  /** Problems of the page's own collection. */
  const itemIssues = useMemo(() => pageIssues(docErrors, wording), [docErrors, wording]);
  const seo = seoProblems(draft.seo);
  const invalid = hasDraftErrors({ ...errors, document: docErrors }) || seoProblems.any(seo) || Object.keys(serverFields).length > 0;

  /** Validates the draft now (a save must not trust a result that is up to 150 ms old). */
  const validateNow = useCallback((d: PageDraft = hRef.current.present) => {
    const result = compute(d);
    const problems = seoProblems(d.seo);
    checked.current = { draft: d, refs, catalog };
    setErrors(result);
    return { errors: result, seo: problems, invalid: hasDraftErrors(result) || seoProblems.any(problems), count: result.document.length + (result.title ? 1 : 0) + (result.slug ? 1 : 0) + seoProblems.count(problems) };
  }, [compute, refs, catalog]);

  // --- Editing
  const edit = useCallback(
    (fn: (d: PageDraft) => PageDraft, key?: string) => {
      if (readOnlyRef.current) return;
      apply(h => push(h, fn(h.present), key));
    },
    [apply],
  );
  const editDoc = useCallback((fn: (d: PageDocument) => PageDocument, key?: string) => edit(d => {
    const next = fn(d.document);
    return next === d.document ? d : { ...d, document: next };
  }, key), [edit]);

  const docNow = () => hRef.current.present.document;
  const editSettings = useCallback((id: string, patch: Record<string, unknown>) => {
    editDoc(d => updateSettings(d, id, patch), `settings:${id}:${Object.keys(patch).join(',')}`);
  }, [editDoc]);
  const setHideOn = useCallback((id: string, hideOn: Device[]) => editDoc(d => setHidden(d, id, hideOn)), [editDoc]);
  /** Sets (or removes, with `undefined`) one style key of one layer of a block: one undo step. */
  const editStyle = useCallback((id: string, layer: Layer, key: string, value: string | boolean | undefined) => editDoc(d => setStyle(d, id, layer, key, value)), [editDoc]);
  const toggleHide = useCallback((id: string, device: Device) => editDoc(d => toggleHideModel(d, id, device)), [editDoc]);
  const add = useCallback((type: string): string => {
    if (readOnlyRef.current) return '';
    const plan = addTarget(docNow(), catalog, selRef.current, type, pageContext.kind);
    if ('problem' in plan) return '';
    const result = addBlock(docNow(), catalog, type, plan.target);
    if (!result.id) return '';
    editDoc(() => result.doc);
    select(result.id);
    return result.id;
  }, [catalog, editDoc, select, pageContext.kind]);
  /** Adds a new block of `type` at an exact place (the canvas: a "+" handle, the picker, a drag from the library) and selects it. */
  const addAt = useCallback((type: string, target: Target): string => {
    if (readOnlyRef.current) return '';
    const result = addBlock(docNow(), catalog, type, target);
    if (!result.id) return '';
    editDoc(() => result.doc);
    select(result.id, 'preview');
    return result.id;
  }, [catalog, editDoc, select]);
  const remove = useCallback((id: string) => {
    if (readOnlyRef.current) return;
    const before = docNow();
    const next = removeBlock(before, id);
    if (next === before) return;
    const stillThere = selRef.current && findBlock(next, selRef.current);
    editDoc(() => next);
    if (!stillThere) select(selRef.current === id ? nextSelectionAfterRemove(before, id) : null);
  }, [editDoc, select]);
  const duplicate = useCallback((id: string) => {
    if (readOnlyRef.current) return '';
    const result = duplicateBlock(docNow(), catalog, id);
    if (!result.id) return '';
    editDoc(() => result.doc);
    select(result.id);
    return result.id;
  }, [catalog, editDoc, select]);
  const moveBy = useCallback((id: string, delta: number) => editDoc(d => moveByModel(d, catalog, id, delta)), [catalog, editDoc]);
  const nest = useCallback((id: string) => editDoc(d => nestBlock(d, catalog, id)), [catalog, editDoc]);
  const unnest = useCallback((id: string) => editDoc(d => unnestBlock(d, catalog, id)), [catalog, editDoc]);
  const drop = useCallback((activeId: string, plan: DropPlan) => editDoc(d => applyDrop(d, catalog, activeId, plan)), [catalog, editDoc]);

  const editDraft = useCallback((patch: Partial<Pick<PageDraft, 'title' | 'slug' | 'layout' | 'seo' | 'inSitemap' | 'header' | 'footer'>>, key?: string) => {
    edit(d => ({ ...d, ...patch }), key ?? `page:${Object.keys(patch).join(',')}`);
    setServerFields(prev => {
      const keys = Object.keys(patch).filter(k => k in prev);
      if (keys.length === 0) return prev;
      const next = { ...prev };
      keys.forEach(k => delete next[k]);
      return next;
    });
  }, [edit]);

  /** Puts a stored revision into the draft as one undoable edit (the page keeps its address). */
  const loadSnapshot = useCallback((snapshot: RevisionSnapshot['snapshot']) => {
    edit(d => ({ ...d, title: snapshot.title, layout: snapshot.layout, seo: { ...snapshot.seo }, inSitemap: snapshot.inSitemap, document: snapshot.document, header: snapshot.header ?? 'default', footer: snapshot.footer ?? 'default' }));
    select(null);
  }, [edit, select]);

  const undo = useCallback(() => {
    if (readOnlyRef.current) return;
    apply(undoHistory);
  }, [apply]);
  const redo = useCallback(() => {
    if (readOnlyRef.current) return;
    apply(redoHistory);
  }, [apply]);

  // --- Clipboard (localStorage: shared with the editors of other pages)
  const [clipboardCount, setClipboardCount] = useState(() => {
    const ls = storage();
    return ls ? readClipboard(ls, catalog).length : 0;
  });
  useEffect(() => {
    const refresh = () => {
      const ls = storage();
      setClipboardCount(ls ? readClipboard(ls, catalog).length : 0);
    };
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [catalog]);
  const copy = useCallback((id: string): boolean => {
    const found = findBlock(docNow(), id);
    const ls = storage();
    if (!found || !ls || !copyBlocks(ls, [found.block])) return false;
    setClipboardCount(1);
    return true;
  }, []);
  const paste = useCallback((): number => {
    if (readOnlyRef.current) return 0;
    const ls = storage();
    const blocks: BlockNode[] = ls ? readClipboard(ls, catalog) : [];
    if (blocks.length === 0) return 0;
    const result = pasteBlocks(docNow(), catalog, blocks, pasteTarget(docNow(), catalog, selRef.current));
    if (result.ids.length === 0) return 0;
    editDoc(() => result.doc);
    select(result.ids[0]);
    return result.ids.length;
  }, [catalog, editDoc, select]);
  /** Inserts copies of blocks where a paste goes (a saved block of the library): they are selected; returns how many went in. */
  const insertBlocks = useCallback((blocks: BlockNode[]): number => {
    if (readOnlyRef.current || blocks.length === 0) return 0;
    const result = pasteBlocks(docNow(), catalog, blocks, pasteTarget(docNow(), catalog, selRef.current));
    if (result.ids.length === 0) return 0;
    editDoc(() => result.doc);
    select(result.ids[0]);
    return result.ids.length;
  }, [catalog, editDoc, select]);
  /** Turns the block into a `shared` block that shows the part (the part's document holds the block now): one undo step. */
  const convertToShared = useCallback((id: string, partId: string) => editDoc(d => convertToSharedDoc(d, id, partId)), [editDoc]);
  const clearCopied = useCallback(() => {
    const ls = storage();
    if (ls) clearClipboard(ls);
    setClipboardCount(0);
  }, []);

  // --- After a save
  /** The server's answer to a save of `sent`: the page replaces ours; what was sent is the saved state (later edits stay dirty). */
  const applySaved = useCallback((saved: Page, sent: PageDraft) => {
    setPage(saved);
    setServerDoc([]);
    setServerFields({});
    apply(h => ({ ...h, saved: JSON.stringify(sent), lastKey: null, lastAt: 0 }));
  }, [apply]);

  const rows: FlatRow[] = useMemo(() => flatten(doc), [doc]);
  const outgoing = useCallback((d: PageDraft = hRef.current.present): PageDraft => ({
    ...d,
    slug: effectiveSlug(d, home, neverPublished),
    document: normalizeDocument(d.document, catalog),
  }), [catalog, home, neverPublished]);
  const body = useCallback((revision: number, d?: PageDraft) => toInput(outgoing(d), revision), [outgoing]);

  return {
    page, setPage, draft, doc, rows, history, dirty, canUndo: history.canUndo, canRedo: history.canRedo, neverPublished,
    selectedId: current, selectedFrom, select,
    errors, docErrors, grouped, errored, selectedErrors, selectedStyleErrors, selectedIssues, itemIssues, pageContext, seo, invalid, validateNow,
    serverFields, setServerDoc: showServerDoc, setServerFields,
    getDraft: () => hRef.current.present,
    edit, editDoc, editSettings, editStyle, setHideOn, toggleHide, add, addAt, remove, duplicate, moveBy, nest, unnest, drop, editDraft, loadSnapshot, undo, redo,
    clipboardCount, copy, paste, clearCopied, insertBlocks, convertToShared,
    applySaved, outgoing, body,
  };
}
export type Editor = ReturnType<typeof useEditor>;
