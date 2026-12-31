import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { catalog as bundledCatalog, type Catalog, type CollectionInfo, type Refs, type SiteBundle } from '@qodalis/site-engine';
import { EmptyState, ErrorState, SkeletonText, Tabs, tabId, useApi, useAsync, useConfirm, useConsole, useIsPhone, useLiveReload, usePageContext, useSiteBuilderExtensions } from '@qodalis/console-kit';
import { addFromTheme, getTheme } from '../themesApi';
import { humanPageName } from '../themesView';
import { createPart, errorBody, getCatalog, getDraftBundle, getPage, getPart, getSite, isCode, type Page, type PartKind, type PartSummary, type Site, type SiteInfo } from '../api';
import { useSiteInfo } from '../hooks';
import { useI18n } from '../i18n';
import { useErrorText } from '../errors';
import { publishSite } from '../publish';
import { invalidateSiteData, useSiteData } from '../pickers/data';
import PartNameDialog from '../PartNameDialog';
import { abilities, editorPath, pageUrl, partEditorUrl, sitePath, type Abilities } from '../siteView';
import { BUTTON } from '../ui';
import AdvancedTab from './AdvancedTab';
import BlockForm from './BlockForm';
import { actionIdsOfBlock } from './actionLinks';
import { usePacks } from './usePacks';
import { countPlaceholderActions } from '../actionsView';
import { deleteAction, getAction, getActionUsage } from '../actionsApi';
import { applyBuilderExtensions } from './builderExtensions';
import BlockLibrary from './BlockLibrary';
import LeftTabs from './LeftTabs';
import EditorToolbar from './EditorToolbar';
import { panelsDrawer, useEditorWidth } from './barMode';
import { defaultZoom, parseZoom, reveal, readSession, saveState, toggled, writeSession, type Zoom } from './layoutModel';
import { findBlock, flatten, setStyle, updateSettings, type Device } from './model';
import { MediaPickerHost } from './pickMedia';
import Outline, { type OutlineActions } from './Outline';
import PageForm from './PageForm';
import PreviewDataBar from './PreviewDataBar';
import PreviewPane from './PreviewPane';
import type { CanvasActions, CanvasApi, PartRegion } from './canvas/Canvas';
import { documentOfBlock, sharedProblem } from './partsModel';
import { collectionsUsed, previewData, useSampleRows } from './sampleRows';
import RevisionsPanel from './RevisionsPanel';
import RightPanelHeader from './RightPanelHeader';
import StyleTab from './StyleTab';
import { overridesOf } from './styleModel';
import { useEditor } from './useEditor';
import { useSavePage } from './useSavePage';

/** The page editor (`/<site>/pages/<page>`): loads the page, the site, the catalogue and the draft bundle, then shows the editor. */
export default function EditorPage({ siteId, pageId }: { siteId: string; pageId: string }) {
  const { t } = useI18n();
  const api = useApi();
  const { hasPermission, navigate } = useConsole();
  const can = useMemo(() => abilities(hasPermission), [hasPermission]);
  const pageLoad = useAsync(async () => {
    try {
      return { page: await getPage(api, pageId) };
    } catch (err) {
      if (errorBody(err)?.status === 404) return { page: null };
      throw err;
    }
  }, [api, pageId]);
  const siteLoad = useAsync(() => getSite(api, siteId), [api, siteId]);
  const info = useSiteInfo();
  const catalogLoad = useAsync<Catalog>(() => getCatalog(api, siteId).catch(() => bundledCatalog), [api, siteId]);
  const bundleLoad = useAsync(async () => (await getDraftBundle(api, siteId)).bundle, [api, siteId]);
  // A reload (after a conflict or a restore) replaces the page and starts the editor again
  const [reloaded, setReloaded] = useState<{ page: Page; key: number } | null>(null);
  const back = () => navigate(sitePath(siteId));

  const failure = pageLoad.error ?? siteLoad.error ?? info.error ?? catalogLoad.error;
  if (failure) {
    return (
      <div className="space-y-3 p-4 sm:p-6">
        <ErrorState error={failure} onRetry={() => { pageLoad.refetch(); siteLoad.refetch(); info.refetch(); catalogLoad.refetch(); }} />
        <button type="button" className={BUTTON} onClick={back}>{t('site.editor.back')}</button>
      </div>
    );
  }
  const page = reloaded?.page ?? pageLoad.data?.page;
  if (!pageLoad.data || !siteLoad.data || !info.data || !catalogLoad.data) {
    return <div className="p-4 sm:p-6"><SkeletonText lines={6} label={t('site.editor.loading')} /></div>;
  }
  if (!page || page.siteId !== siteId) {
    return (
      <div className="p-4 sm:p-6">
        <EmptyState
          message={t('site.editor.notFound')}
          detail={t('site.editor.notFoundHint')}
          action={<button type="button" className={BUTTON} onClick={back}>{t('site.editor.back')}</button>}
        />
      </div>
    );
  }
  return (
    <EditorShell
      key={`${page.id}:${reloaded?.key ?? 0}`}
      site={siteLoad.data}
      info={info.data}
      page={page}
      catalog={catalogLoad.data}
      can={can}
      bundle={bundleLoad.data}
      bundleError={bundleLoad.error}
      refreshBundle={() => void bundleLoad.refresh()}
      retryBundle={bundleLoad.refetch}
      onReplaced={next => setReloaded(prev => ({ page: next, key: (prev?.key ?? 0) + 1 }))}
    />
  );
}

function Notice({ tone = 'info', children, action }: { tone?: 'info' | 'warning'; children: ReactNode; action?: ReactNode }) {
  const color = tone === 'warning' ? 'border-warning/40 bg-warning/10 text-warning' : 'border-info/40 bg-info/10 text-info';
  return (
    <div role={tone === 'info' ? 'status' : 'alert'} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${color}`}>
      <div className="min-w-0 break-words">{children}</div>
      {action && <div className="flex gap-2">{action}</div>}
    </div>
  );
}

/** Elements that answer Escape themselves (an open menu, list or dialog): Escape then does not leave full screen. */
const OVERLAY = '[role="menu"], [role="listbox"], [role="dialog"], [data-canvas-popup], [role="combobox"][aria-expanded="true"], button[aria-haspopup][aria-expanded="true"]';
const RIGHT_TAB_KEY = 'site.editor.rightTab';
const FULLSCREEN_KEY = 'site.editor.fullscreen';
const ZOOM_KEY = 'site.editor.zoom';
type LeftTab = 'layers' | 'blocks';
type RightTab = 'content' | 'style' | 'advanced';

const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const FIRST_CONTROL = 'input:not([type="hidden"]):not(:disabled), textarea:not(:disabled), select:not(:disabled), button:not(:disabled)';

type PhoneTab = 'outline' | 'preview' | 'settings';

interface ShellProps {
  site: Site;
  info: SiteInfo;
  page: Page;
  catalog: Catalog;
  can: Abilities;
  bundle: SiteBundle | null;
  bundleError: string | null;
  refreshBundle: () => void;
  retryBundle: () => void;
  /** The server's page replaces the editor's (reload, restore). */
  onReplaced: (page: Page) => void;
}

function EditorShell({ site, info, page: initialPage, catalog: serverCatalog, can, bundle, bundleError, refreshBundle, retryBundle, onReplaced }: ShellProps) {
  const { t, blockTitle } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify, navigate } = useConsole();
  const { confirm, dialog } = useConfirm();
  const phone = useIsPhone();
  const readOnly = !can.edit;

  const media = useSiteData('media', site.id);
  const pages = useSiteData('pages', site.id);
  const forms = useSiteData('forms', site.id);
  const collections = useSiteData('collections', site.id);
  const texts = useSiteData('texts', site.id);
  const snippetParts = useSiteData('snippetParts', site.id);
  const sharedParts = useSiteData('sharedParts', site.id);
  // The collections the site may use (and the item pages of them) are what the engine checks the data blocks against; a server
  // that cannot list them leaves them unchecked here (the server checks on save)
  const refs = useMemo<Refs | undefined>(() => {
    if (!media.data || !pages.data || !forms.data || !(collections.data || collections.error)) return undefined;
    const known: Record<string, CollectionInfo> | undefined = collections.data
      ? Object.fromEntries(collections.data.map(c => [c.id, { label: c.label, keyField: c.keyField, fields: c.fields }]))
      : undefined;
    return {
      mediaIds: media.data.map(m => m.id),
      pageIds: pages.data.map(p => p.id),
      formIds: forms.data.map(f => f.id),
      paletteIds: (site.theme.palette ?? []).map(c => c.id),
      ...(known ? { collections: known } : {}),
      itemPages: Object.fromEntries(pages.data.filter(p => p.kind === 'item' && p.itemCollection).map(p => [p.id, p.itemCollection as string])),
    };
  }, [media.data, pages.data, forms.data, collections.data, collections.error, site.theme.palette]);
  const home = initialPage.id === site.homePageId;
  // The blocks other plugins' Console modules registered, on top of what the server's catalogue has
  const extensions = useSiteBuilderExtensions();
  // the packs whose blocks run a script on the live page (the canvas shows their template only)
  const { scriptPacks, disabledPacks } = usePacks();
  const { catalog, inspectors, packNames } = useMemo(() => applyBuilderExtensions(serverCatalog, extensions), [serverCatalog, extensions]);
  const ed = useEditor({ page: initialPage, catalog, refs, home, readOnly });
  const { page } = ed;
  // What the person looks at, for the AI assistant: the page by its own id (the id every tool takes); the site is in the data
  usePageContext({ plugin: 'site', kind: 'page', id: initialPage.id, title: initialPage.title, data: { siteId: site.id, siteName: site.name, pageId: initialPage.id, path: initialPage.path } });
  // The assistant changed something: the page is read again and replaces the editor, but never while it holds unsaved edits (the reload waits until they are saved or undone)
  useLiveReload('site:*', () => {
    invalidateSiteData(site.id);
    refreshBundle();
    void getPage(api, initialPage.id).then(next => { if (next.updatedAt !== page.updatedAt) onReplaced(next); }, () => undefined);
  }, { paused: ed.dirty });

  const [device, setDevice] = useState<Device>('desktop');
  // The zoom the person chose (kept for the browser session); until then the device's own default: Fit for the desktop, 100% for a phone and a tablet
  const [zoomChoice, setZoomChoice] = useState<Zoom | null>(() => parseZoom(readSession(ZOOM_KEY)));
  const zoom = zoomChoice ?? defaultZoom(device);
  const setZoom = useCallback((next: Zoom) => {
    setZoomChoice(next);
    writeSession(ZOOM_KEY, String(next));
  }, []);
  // what the preview draws the page at (the zoom button shows it for Fit)
  const [previewScale, setPreviewScale] = useState(1);
  const [leftTab, setLeftTab] = useState<LeftTab>('layers');
  // The right tab is the person's habit: it stays when the selection changes and for the rest of the browser session
  const [rightTab, setRightTab] = useState<RightTab>(() => {
    const saved = readSession(RIGHT_TAB_KEY);
    return saved === 'style' || saved === 'advanced' ? saved : 'content';
  });
  const chooseRightTab = useCallback((next: RightTab) => {
    setRightTab(next);
    writeSession(RIGHT_TAB_KEY, next);
  }, []);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [layerHover, setLayerHover] = useState<string | null>(null);
  const [canvasHover, setCanvasHover] = useState<string | null>(null);
  const [searchTick, setSearchTick] = useState(0);
  // A narrow editor: the left panel is a drawer over the page, opened from the bar. The width is the one the bar measures.
  const rootEl = useRef<HTMLDivElement>(null);
  const editorWidth = useEditorWidth(rootEl, 'self');
  const drawerMode = !phone && panelsDrawer(editorWidth);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerEl = useRef<HTMLDivElement>(null);
  const showDrawer = drawerMode && drawerOpen;
  // a wide editor has no drawer: it starts closed the next time the editor narrows
  if (!drawerMode && drawerOpen) setDrawerOpen(false);
  useEffect(() => {
    if (!showDrawer) return;
    // a press outside the drawer, its button and the menus and dialogs of the page closes it
    const onPress = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target || drawerEl.current?.contains(target) || target.closest('[data-panels-toggle], [role="menu"], [role="dialog"], [role="listbox"]')) return;
      setDrawerOpen(false);
    };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [showDrawer]);
  const [fullscreenOn, setFullscreenOn] = useState(() => readSession(FULLSCREEN_KEY) === '1');
  const fullscreen = fullscreenOn && !phone;
  const toggleEl = useRef<HTMLButtonElement | null>(null);
  const exitEl = useRef<HTMLButtonElement | null>(null);
  const setToggleEl = useCallback((el: HTMLButtonElement | null) => {
    toggleEl.current = el;
  }, []);
  const setExitEl = useCallback((el: HTMLButtonElement | null) => {
    exitEl.current = el;
  }, []);
  const focusAfter = useRef<'exit' | 'toggle' | null>(null);
  const setFullscreen = useCallback((on: boolean) => {
    focusAfter.current = on ? 'exit' : 'toggle';
    setFullscreenOn(on);
    writeSession(FULLSCREEN_KEY, on ? '1' : null);
  }, []);
  const [settingsOn, setSettingsOn] = useState(false);
  const [tab, setTab] = useState<PhoneTab>('outline');
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [formTick, setFormTick] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  // The media the pickers list belong in the preview at once (the bundle was read earlier)
  const previewBundleData = useMemo<SiteBundle | null>(() => {
    if (!bundle) return null;
    if (!media.data && !collections.data && !texts.data) return bundle;
    const fromList = Object.fromEntries((media.data ?? []).map(m => [m.id, { url: m.url, alt: m.alt, width: m.width, height: m.height, contentType: m.mime }]));
    // The collections the site may use belong in the bundle too (the one just allowed, or chosen in a list)
    const allowed = Object.fromEntries((collections.data ?? []).map(c => [c.id, { label: c.label, keyField: c.keyField, fields: c.fields }]));
    // the site's texts as the pickers know them (one just created or changed shows in the preview at once)
    const withTexts = texts.data ? { ...bundle.site, texts: Object.fromEntries(texts.data.map(x => [x.name, x.value])) } : bundle.site;
    return { ...bundle, site: withTexts, media: { ...bundle.media, ...fromList }, collections: { ...allowed, ...bundle.collections } };
  }, [bundle, media.data, collections.data, texts.data]);

  // Sample rows for every collection the page shows; an item page previews with the chosen row
  const pageInfo = useMemo(() => ({ id: page.id, kind: page.kind ?? 'page', itemCollection: page.itemCollection ?? null }), [page.id, page.kind, page.itemCollection]);
  const used = useMemo(() => collectionsUsed(ed.doc, pageInfo), [ed.doc, pageInfo]);
  const sample = useSampleRows(site.id, used);
  const [rowIndex, setRowIndex] = useState(0);
  const itemCount = pageInfo.itemCollection ? sample.entries[pageInfo.itemCollection]?.rows.length ?? 0 : 0;
  const row = Math.min(rowIndex, Math.max(itemCount - 1, 0));
  const sampleData = useMemo(() => previewData(sample.entries, used, pageInfo.kind === 'item' ? pageInfo.itemCollection : null, row), [sample.entries, used, pageInfo, row]);

  const showBlock = useCallback((id: string) => {
    ed.select(id);
    setSettingsOn(false);
  }, [ed.select]); // eslint-disable-line react-hooks/exhaustive-deps
  const showSettings = useCallback(() => {
    setSettingsOn(true);
    setTab('settings');
  }, []);
  // Actions whose last button was deleted and the person agreed to remove: the server refuses (409 in_use) while a saved page still has the button, so they are removed after the next save
  const pendingActions = useRef<Array<{ actionId: string; name: string }>>([]);
  const flushActions = useCallback(async () => {
    const queue = pendingActions.current.splice(0);
    for (const item of queue) {
      try {
        await deleteAction(api, site.id, item.actionId);
        notify(t('site.actions.removed', { name: item.name }), 'success');
      } catch (err) {
        // 403: the person may not remove the flow behind the button (nothing changed); 409 in use (a page or part still has a button for it): it stays, and shows in Site → Flows
        if (errorBody(err)?.status === 403) notify(t('site.actions.removeForbidden', { name: item.name }), 'error');
      }
    }
  }, [api, site.id, notify, t]);
  // a button that starts nothing yet is saved and published (shown disabled): the person is told, nothing is blocked
  const warnNoAction = useCallback(() => {
    const count = countPlaceholderActions(ed.doc.blocks);
    if (count > 0) notify(t('site.editor.noActionYet', { count }), 'info');
  }, [ed.doc, notify, t]);
  const { save, saving, conflict, setConflict, keepMine } = useSavePage({
    ed,
    onSaved: () => {
      refreshBundle();
      void flushActions();
      warnNoAction();
    },
    onFieldError: showSettings,
    onBlockError: id => {
      showBlock(id);
      setTab('settings');
      setRightTab('content');
    },
  });

  // --- Leaving
  useEffect(() => {
    if (!ed.dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [ed.dirty]);
  const leave = async (to: string) => {
    if (ed.dirty) {
      const ok = await confirm({ title: t('site.editor.leave.title'), message: t('site.editor.leave.message'), confirmLabel: t('site.editor.leave.confirm'), cancelLabel: t('site.editor.leave.stay'), tone: 'danger' });
      if (!ok) return;
    }
    navigate(to);
  };

  // --- Parts: edit the header, footer or shared block the page shows, keep a block, share a block, keep the page as a template
  const openPart = useCallback((part: PartRegion) => void leave(partEditorUrl(site.id, part.id, editorPath(site.id, page.id))), [site.id, page.id, ed.dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  const [nameDialog, setNameDialog] = useState<{ kind: 'snippet' | 'shared' | 'template'; blockId?: string; initial: string } | null>(null);
  const [savedBusy, setSavedBusy] = useState<string | null>(null);
  const invalidateKind = (kind: PartKind) => invalidateSiteData(site.id, kind === 'snippet' ? 'snippetParts' : kind === 'shared' ? 'sharedParts' : kind === 'template' ? 'templateParts' : undefined);
  const titleOfBlock = useCallback((id: string) => {
    const type = findBlock(ed.doc, id)?.block.type ?? '';
    return blockTitle(type, catalog.blocks.find(b => b.type === type)?.title ?? type).slice(0, 100);
  }, [ed.doc, catalog, blockTitle]);
  const askSnippet = useCallback((id: string) => setNameDialog({ kind: 'snippet', blockId: id, initial: titleOfBlock(id) }), [titleOfBlock]);
  const askShared = useCallback((id: string) => {
    if (sharedProblem(ed.doc, id) === 'holds_shared') {
      notify(t('site.library.convertHoldsShared'), 'error');
      return;
    }
    setNameDialog({ kind: 'shared', blockId: id, initial: titleOfBlock(id) });
  }, [ed.doc, notify, t, titleOfBlock]);
  const submitName = async (name: string) => {
    const dialogState = nameDialog;
    if (!dialogState) return;
    if (dialogState.kind === 'template') {
      await createPart(api, site.id, { kind: 'template', name, document: ed.outgoing().document });
      invalidateKind('template');
      setNameDialog(null);
      notify(t('site.library.template.saved', { name }), 'success');
      return;
    }
    const document = dialogState.blockId ? documentOfBlock(ed.doc, dialogState.blockId) : null;
    if (!document) return;
    const created = await createPart(api, site.id, { kind: dialogState.kind, name, document });
    invalidateKind(dialogState.kind);
    setNameDialog(null);
    if (dialogState.kind === 'shared' && dialogState.blockId) {
      ed.convertToShared(dialogState.blockId, created.id);
      notify(t('site.library.shared.converted', { name }), 'success');
    } else notify(t('site.library.snippet.saved', { name }), 'success');
  };
  /** A saved block goes in as a copy (its blocks get fresh ids); a shared block as a `shared` block that shows the part. */
  const addSaved = async (part: PartSummary) => {
    if (part.kind === 'shared') {
      const id = ed.add('shared');
      if (id) {
        ed.editSettings(id, { part: part.id });
        setSettingsOn(false);
        setTab('settings');
        chooseRightTab('content');
        focusForm();
      }
      return;
    }
    setSavedBusy(part.id);
    try {
      const full = await getPart(api, part.id);
      const count = ed.insertBlocks(full.document.blocks);
      if (count > 0) {
        setSettingsOn(false);
        notify(t('site.library.snippet.added', { name: part.name }), 'success');
      } else notify(t('site.library.snippet.noRoom'), 'error');
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setSavedBusy(null);
    }
  };

  // The ready sections of the site's theme: added to the library (shared parts) the first time, then reused
  const themeId = site.themeId && site.themeId !== 'base' ? site.themeId : null;
  const themeLoad = useAsync(() => (themeId ? getTheme(api, themeId) : Promise.resolve(null)), [api, themeId]);
  const themeParts = useRef(new Map<string, PartSummary>());
  const [sectionBusy, setSectionBusy] = useState<string | null>(null);
  const addThemeSection = async (id: string) => {
    setSectionBusy(id);
    try {
      let part = themeParts.current.get(id);
      if (!part) {
        const added = await addFromTheme(api, site.id, { themeId: themeId ?? undefined, sections: [id] });
        const made = added.parts[0];
        if (!made) throw new Error('the server added no section');
        part = { id: made.id, siteId: site.id, kind: made.kind as PartKind, name: made.name, revision: 1, createdAt: '', updatedAt: '', createdBy: null, updatedBy: null };
        themeParts.current.set(id, part);
        invalidateKind(part.kind);
      }
      await addSaved(part);
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setSectionBusy(null);
    }
  };

  // --- Outline and library
  const focusForm = () => setFormTick(n => n + 1);
  useEffect(() => {
    if (formTick === 0) return;
    formRef.current?.querySelector<HTMLElement>(FIRST_CONTROL)?.focus();
  }, [formTick]);

  // The search of the library takes the focus once its tab is showing
  useEffect(() => {
    if (searchTick === 0) return;
    searchRef.current?.focus();
  }, [searchTick]);
  const focusSearch = useCallback(() => {
    setDrawerOpen(true);
    setLeftTab('blocks');
    setSearchTick(n => n + 1);
  }, []);

  // Full screen: the page behind does not scroll, the focus follows the button that is on screen
  useEffect(() => {
    if (!fullscreen) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, [fullscreen]);
  useEffect(() => {
    const target = focusAfter.current;
    focusAfter.current = null;
    if (target === 'exit') exitEl.current?.focus();
    else if (target === 'toggle') toggleEl.current?.focus();
  }, [fullscreenOn]);

  // The layers: the selected block is never inside a fold (the selection comes from the canvas, a new block, undo)
  const [revealedFor, setRevealedFor] = useState<string | null>(null);
  if (ed.selectedId !== revealedFor) {
    setRevealedFor(ed.selectedId);
    if (ed.selectedId) setCollapsed(c => reveal(c, ed.doc, ed.selectedId!));
  }
  const foldRow = useCallback((id: string, fold: boolean) => setCollapsed(c => toggled(c, id, fold)), []);

  const { select, remove: removeBlockNow, duplicate, moveBy, nest, unnest, toggleHide, copy, paste, drop, add, addAt } = ed;
  // Deleting the last button that uses an action offers to remove the action and the flow it made
  const offerActionRemoval = useCallback(async (actionIds: string[], removedIds: Set<string>) => {
    for (const actionId of actionIds) {
      try {
        const usage = await getActionUsage(api, site.id, actionId);
        if (usage.pages.some(u => !(u.pageId === page.id && removedIds.has(u.blockId)))) continue;
        const action = await getAction(api, site.id, actionId);
        const ok = await confirm({
          title: t('site.actions.removeTitle', { name: action.name }),
          message: action.recipe ? t('site.actions.removeMessageFlow', { flow: action.flow?.title ?? action.flow?.name ?? '' }) : t('site.actions.removeMessage'),
          confirmLabel: t('site.actions.removeConfirm'),
          cancelLabel: t('site.actions.keep'),
          tone: 'danger',
        });
        if (ok) pendingActions.current.push({ actionId, name: action.name });
      } catch {
        // the action is left as it is: it shows in Site → Flows, where it can be removed
      }
    }
  }, [api, site.id, page.id, confirm, notify, t]);
  const remove = useCallback((id: string) => {
    const found = findBlock(ed.doc, id);
    const actionIds = found ? actionIdsOfBlock(found.block) : [];
    const removed = found ? new Set(flatten({ version: 1, blocks: [found.block] }).map(r => r.block.id)) : new Set<string>();
    removeBlockNow(id);
    if (actionIds.length > 0) void offerActionRemoval(actionIds, removed);
  }, [ed.doc, removeBlockNow, offerActionRemoval]);
  const actions = useMemo<OutlineActions>(() => ({
    select: id => {
      select(id);
      setSettingsOn(false);
    },
    edit: id => {
      select(id);
      setSettingsOn(false);
      setTab('settings');
      chooseRightTab('content');
      focusForm();
    },
    remove,
    duplicate: id => void duplicate(id),
    moveBy,
    nest,
    unnest,
    toggleHide,
    copy: id => {
      const ok = copy(id);
      notify(ok ? t('site.editor.copied') : t('site.editor.copyFailed'), ok ? 'success' : 'error');
    },
    paste: () => {
      const count = paste();
      if (count > 0) notify(t('site.editor.pasted', { count }), 'success');
      else notify(t('site.editor.pasteNothing'), 'info');
    },
    addInside: id => {
      if (id) {
        select(id);
        setSettingsOn(false);
      }
      setTab('outline');
      focusSearch();
    },
    drop,
    hover: setLayerHover,
    ...(readOnly ? {} : { saveAsSnippet: askSnippet, convertToShared: askShared }),
  }), [select, remove, duplicate, moveBy, nest, unnest, toggleHide, copy, paste, drop, notify, t, chooseRightTab, focusSearch, readOnly, askSnippet, askShared]);

  // The canvas: the same actions, with the selection coming from the preview (the form shows at once on a phone)
  const canvasApi = useRef<CanvasApi | null>(null);
  const editDoc = ed.editDoc;
  const canvasActions = useMemo<CanvasActions>(() => ({
    select: id => {
      select(id, 'preview');
      setSettingsOn(false);
      if (phone) setTab('settings');
    },
    selectPage: () => {
      select(null);
      setSettingsOn(true);
    },
    edit: actions.edit,
    remove: actions.remove,
    duplicate: actions.duplicate,
    moveBy: actions.moveBy,
    toggleHide: actions.toggleHide,
    copy: actions.copy,
    paste: actions.paste,
    drop: actions.drop,
    addAt: (type, target) => {
      if (addAt(type, target)) setSettingsOn(false);
    },
    // an in-place edit is one undo step (no coalescing with the typing in the form)
    setSettings: (id, patch) => editDoc(d => updateSettings(d, id, patch)),
    ...(readOnly ? {} : { saveAsSnippet: askSnippet, convertToShared: askShared }),
  }), [select, actions, addAt, phone, editDoc, readOnly, askSnippet, askShared]);

  const addBlock = (type: string) => {
    const id = add(type);
    if (!id) return;
    setSettingsOn(false);
    setTab('settings');
    chooseRightTab('content');
    focusForm();
  };

  // --- Save
  const saveOff = saving ? t('site.editor.saving') : !ed.dirty ? t('site.editor.nothingToSave') : ed.invalid ? t('site.editor.fixFirst') : null;
  const saveAndPublish = async () => {
    if (ed.dirty) {
      if (!(await save())) return;
    } else {
      warnNoAction();
    }
    setPublishing(true);
    try {
      const version = await publishSite(api, info, site.id, { publish: [page.id], unpublish: [] });
      notify(t('site.editor.published', { number: version.number }), 'success');
      try {
        ed.setPage(await getPage(api, page.id));
      } catch {
        // the state badge catches up when the page is opened again
      }
    } catch (err) {
      if (isCode(err, 'stale', 409)) notify(t('site.publish.stale'), 'error');
      else if (isCode(err, 'render_on_client', 409)) notify(t('site.publish.renderOnClient'), 'error');
      else notify(`${t('site.editor.publishFailed')}: ${errorText(err)}`, 'error');
    } finally {
      setPublishing(false);
    }
  };

  const reload = async () => {
    try {
      onReplaced(await getPage(api, page.id));
    } catch (err) {
      notify(errorText(err), 'error');
    }
  };

  // --- Keys
  const onKeyDown = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest('[role="dialog"]')) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const typing = !!el.closest(TYPING);
    if (e.key === 'Escape' && showDrawer && !e.defaultPrevented && !el.closest(OVERLAY)) {
      e.preventDefault();
      setDrawerOpen(false);
      rootEl.current?.querySelector<HTMLElement>('[data-panels-toggle]')?.focus();
      return;
    }
    if (e.key === 'Escape' && fullscreen && !e.defaultPrevented && !el.closest(OVERLAY)) {
      e.preventDefault();
      setFullscreen(false);
      return;
    }
    if (mod && e.shiftKey && key === 'f' && !phone) {
      if (!typing) {
        e.preventDefault();
        setFullscreen(!fullscreen);
      }
      return;
    }
    if (mod && key === 's') {
      e.preventDefault();
      if (!saveOff && !readOnly) void save();
      return;
    }
    if (mod && key === 'c' && !typing && el.closest('[role="tree"]') && ed.selectedId && !window.getSelection()?.toString()) {
      e.preventDefault();
      actions.copy(ed.selectedId);
      return;
    }
    if (readOnly || typing) return;
    if (mod && (key === 'z' || key === 'y')) {
      e.preventDefault();
      if (key === 'y' || e.shiftKey) ed.redo();
      else ed.undo();
    } else if (mod && key === 'v' && el.closest('[role="tree"]')) {
      e.preventDefault();
      actions.paste();
    } else if (!mod && !e.altKey && e.key === '/') {
      e.preventDefault();
      setTab('outline');
      focusSearch();
    }
  };

  // --- Panels
  const selected = ed.selectedId ? findBlock(ed.doc, ed.selectedId) : undefined;
  const definition = selected ? catalog.blocks.find(b => b.type === selected.block.type) : undefined;
  const showPage = settingsOn || !selected;
  const live = page.state !== 'draft' || page.publishedRevision !== null;
  const titleError = ed.errors.title;
  const slugError = ed.errors.slug;

  const layers = (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-heading">{t('site.outline.title')}</h3>
        <span className="text-xs text-subtle">{t('site.outline.count', { count: ed.rows.length })}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        <Outline
          doc={ed.doc}
          rows={ed.rows}
          catalog={catalog}
          selectedId={ed.selectedId}
          errored={ed.errored}
          readOnly={readOnly}
          canPaste={ed.clipboardCount > 0}
          actions={actions}
          collapsed={collapsed}
          onToggleCollapse={foldRow}
          hoveredId={canvasHover}
          device={device}
        />
      </div>
    </div>
  );
  const library = readOnly ? null : (
    <div className="flex min-h-0 flex-1 flex-col">
      <BlockLibrary catalog={catalog} packNames={packNames} disabledPacks={disabledPacks} doc={ed.doc} selectedId={ed.selectedId} onAdd={type => { addBlock(type); setDrawerOpen(false); }} pageKind={pageInfo.kind} searchRef={searchRef} onDragStart={(type, x, y) => { setDrawerOpen(false); canvasApi.current?.startLibraryDrag(type, x, y); }} themeSections={themeLoad.data && (themeLoad.data.manifest.sections ?? []).length > 0 ? { themeName: themeLoad.data.name, sections: (themeLoad.data.manifest.sections ?? []).map(id => ({ id, title: humanPageName(id) })), busyId: sectionBusy, onAdd: id => { void addThemeSection(id); setDrawerOpen(false); } } : undefined} saved={{ snippets: snippetParts.data ?? [], shared: sharedParts.data ?? [], loading: snippetParts.loading || sharedParts.loading, failed: !!(snippetParts.error || sharedParts.error), busyId: savedBusy, onAdd: part => { void addSaved(part); setDrawerOpen(false); } }} />
    </div>
  );
  // The left column: Layers (the block tree) and Blocks (the library). Both stay mounted, so the tree keeps its place and the search its text.
  const leftOn: LeftTab = library ? leftTab : 'layers';
  const left = (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {library && (
        <LeftTabs
          idPrefix="edl"
          label={t('site.canvas.left.label')}
          active={leftOn}
          onChange={id => setLeftTab(id as LeftTab)}
          tabs={[{ id: 'layers', label: t('site.canvas.left.layers') }, { id: 'blocks', label: t('site.canvas.left.blocks') }]}
        />
      )}
      <div role={library ? 'tabpanel' : undefined} aria-labelledby={library ? tabId('edl', 'layers') : undefined} hidden={leftOn !== 'layers'} className="min-h-0 flex-1 flex-col data-[on=true]:flex" data-on={leftOn === 'layers'}>
        {layers}
      </div>
      {library && (
        <div role="tabpanel" aria-labelledby={tabId('edl', 'blocks')} hidden={leftOn !== 'blocks'} className="min-h-0 flex-1 flex-col data-[on=true]:flex" data-on={leftOn === 'blocks'}>
          {library}
        </div>
      )}
    </div>
  );
  const preview = (
    <>
    <MediaPickerHost siteId={site.id} />
    <PreviewPane
      bundle={previewBundleData}
      pageInfo={pageInfo}
      data={sampleData}
      header={<PreviewDataBar used={used} sample={sample} itemCollection={pageInfo.kind === 'item' ? pageInfo.itemCollection : null} rowIndex={row} onRow={setRowIndex} />}
      bundleError={bundleError}
      onRetry={retryBundle}
      pageId={page.id}
      draft={ed.draft}
      path={page.path}
      device={phone ? 'desktop' : device}
      zoom={phone ? 100 : zoom}
      onScale={setPreviewScale}
      selectedId={ed.selectedId}
      scrollToSelected={ed.selectedFrom === 'outline'}
      canvas={{ doc: ed.doc, catalog, rows: ed.rows, readOnly, canPaste: ed.clipboardCount > 0, actions: canvasActions, apiRef: canvasApi, hoveredId: layerHover, onHover: setCanvasHover, onEditPart: openPart, scriptPacks }}
    />
    </>
  );
  const blockForm = selected && definition ? (
    <div data-testid="right-panel" className="min-h-0 flex-1 overflow-y-auto pr-1">
      <RightPanelHeader
        type={definition.type}
        title={blockTitle(definition.type, definition.title)}
        subtitle={selected.block.type}
        note={(definition as { script?: boolean }).script ? t('site.canvas.right.scriptHint') : undefined}
        badge={readOnly ? t('site.canvas.right.readOnly') : undefined}
        idPrefix="edr"
        label={t('site.canvas.right.label')}
        active={rightTab}
        onChange={id => chooseRightTab(id as RightTab)}
        tabs={[
          { id: 'content', label: t('site.canvas.right.content') },
          { id: 'style', label: t('site.canvas.right.style'), errorLabel: ed.selectedStyleErrors.size > 0 ? t('site.canvas.style.tabErrors', { name: t('site.canvas.right.style') }) : undefined },
          { id: 'advanced', label: t('site.canvas.right.advanced') },
        ]}
      />
      <div ref={formRef} role="tabpanel" aria-labelledby={tabId('edr', rightTab)} tabIndex={rightTab === 'style' ? 0 : undefined} className="pt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        {rightTab === 'content' && (
          <BlockForm
            key={selected.block.id}
            siteId={site.id}
            block={selected.block}
            definition={definition}
            inspector={inspectors.get(selected.block.type)}
            errors={ed.selectedErrors}
            issues={ed.selectedIssues}
            page={pageInfo}
            onChange={patch => ed.editSettings(selected.block.id, patch)}
            disabled={readOnly}
            hideHeader
          />
        )}
        {rightTab === 'style' && (
          <StyleTab
            key={selected.block.id}
            siteId={site.id}
            block={selected.block}
            definition={definition}
            device={device}
            styles={catalog.styles}
            theme={site.theme}
            errors={ed.selectedStyleErrors}
            onChange={(layer, key, value) => ed.editStyle(selected.block.id, layer, key, value)}
            onResetKeys={(layer, keys) => ed.editDoc(d => keys.reduce((doc, key) => setStyle(doc, selected.block.id, layer, key, undefined), d))}
            disabled={readOnly}
          />
        )}
        {rightTab === 'advanced' && (
          <AdvancedTab
            key={selected.block.id}
            siteId={site.id}
            block={selected.block}
            definition={definition}
            errors={ed.selectedErrors}
            page={pageInfo}
            onChange={patch => ed.editSettings(selected.block.id, patch)}
            onHideOnChange={hideOn => ed.setHideOn(selected.block.id, hideOn)}
            disabled={readOnly}
            hideHeader
          />
        )}
      </div>
    </div>
  ) : null;
  const side = (
    showPage ? (
      <div data-testid="right-panel" className="min-h-0 flex-1 overflow-y-auto pr-1">
        <RightPanelHeader title={t('site.canvas.right.page')} titleSuffix={t('site.canvas.right.pageSuffix')} subtitle={ed.draft.title || undefined} badge={readOnly ? t('site.canvas.right.readOnly') : undefined} />
        <div ref={formRef} className="space-y-4 pt-1">
          {!selected && !readOnly && <p className="text-xs text-subtle" data-testid="select-hint">{t('site.editor.selectHint')}</p>}
          <PageForm
            siteId={site.id}
            draft={ed.draft}
            home={home}
            neverPublished={ed.neverPublished}
            live={live}
            savedSlug={page.slug}
            titleError={titleError}
            slugError={slugError}
            serverErrors={ed.serverFields}
            seo={ed.seo}
            kind={pageInfo.kind}
            itemCollection={pageInfo.itemCollection}
            path={page.path}
            itemIssues={ed.itemIssues}
            onChange={ed.editDraft}
            disabled={readOnly}
            hideHeader
          />
        </div>
      </div>
    ) : blockForm ?? (selected ? <Notice tone="warning">{t('site.editor.unknownBlock', { type: selected.block.type })}</Notice> : null)
  );

  return (
    <div
      ref={rootEl}
      data-testid="editor-root"
      data-fullscreen={fullscreen || undefined}
      // Above the Console's header and sidebar (z-20, the drawer z-40), below its dialogs (z-50) and menus (z-60)
      className={`flex flex-col gap-3 ${fullscreen ? 'fixed inset-0 z-[45] h-dvh overflow-auto overscroll-contain bg-background p-3' : 'p-4 sm:p-6 lg:h-dvh lg:pb-14'}`}
      onKeyDown={onKeyDown}
    >
      <EditorToolbar
        title={ed.draft.title}
        state={page.state}
        dirty={ed.dirty}
        readOnly={readOnly}
        canUndo={ed.canUndo}
        canRedo={ed.canRedo}
        device={device}
        overrides={selected ? overridesOf(selected.block) : undefined}
        showDevices={!phone}
        zoom={zoom}
        scale={previewScale}
        fullscreen={fullscreen}
        toggleButton={setToggleEl}
        exitButton={setExitEl}
        saveState={saveState({ saving, dirty: ed.dirty, invalid: ed.invalid })}
        settingsOn={showPage}
        canPublish={can.publish}
        saving={saving}
        publishing={publishing}
        saveOff={saveOff}
        viewUrl={page.state !== 'draft' ? pageUrl(site, page) : null}
        editorWidth={editorWidth}
        panels={drawerMode ? { open: drawerOpen, controls: 'site-editor-drawer', onToggle: () => setDrawerOpen(o => !o) } : undefined}
        onBack={() => void leave(sitePath(site.id))}
        onUndo={ed.undo}
        onRedo={ed.redo}
        onDevice={setDevice}
        onZoom={setZoom}
        onFullscreen={setFullscreen}
        onSettings={() => {
          if (settingsOn || !selected) {
            setSettingsOn(false);
            if (!selected) setSettingsOn(true);
          } else setSettingsOn(true);
          setTab('settings');
        }}
        onRevisions={() => setRevisionsOpen(true)}
        onSaveAsTemplate={readOnly ? undefined : () => setNameDialog({ kind: 'template', initial: ed.draft.title.slice(0, 100) })}
        onSave={() => void save()}
        onSaveAndPublish={() => void saveAndPublish()}
      />
      {readOnly && <Notice>{t('site.editor.readOnly')}</Notice>}
      {conflict && (
        <Notice
          tone="warning"
          action={(
            <>
              <button type="button" className={BUTTON} onClick={() => void reload()}>{t('site.editor.conflict.reload')}</button>
              <button type="button" className={BUTTON} disabled={saving} onClick={() => void keepMine()}>{t('site.editor.conflict.keep')}</button>
              <button type="button" className={BUTTON} onClick={() => setConflict(false)}>{t('site.editor.conflict.dismiss')}</button>
            </>
          )}
        >
          {t('site.editor.conflict')}
        </Notice>
      )}

      {phone ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <Tabs
            idPrefix="ed"
            label={t('site.editor.areas')}
            active={tab}
            onChange={id => setTab(id as PhoneTab)}
            tabs={[{ id: 'outline', label: t('site.editor.tab.outline') }, { id: 'preview', label: t('site.editor.tab.preview') }, { id: 'settings', label: t('site.editor.tab.settings') }]}
          />
          <div role="tabpanel" aria-labelledby={tabId('ed', tab)} className="flex min-h-0 flex-1 flex-col gap-3">
            {tab === 'outline' && left}
            {tab === 'preview' && preview}
            {tab === 'settings' && side}
          </div>
        </div>
      ) : (
        <div
          data-testid="editor-grid"
          data-panels={drawerMode ? 'drawer' : 'inline'}
          className={`relative grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-rows-[minmax(0,1fr)] ${drawerMode ? 'grid-cols-[minmax(0,1fr)_17rem]' : 'lg:grid-cols-[18rem_minmax(0,1fr)_22rem]'}`}
        >
          {drawerMode ? (
            <div
              ref={drawerEl}
              id="site-editor-drawer"
              role="region"
              aria-label={t('site.editor.outlineArea')}
              data-testid="editor-drawer"
              hidden={!drawerOpen}
              className={`absolute inset-y-0 left-0 z-30 w-72 max-w-full flex-col gap-3 overflow-hidden rounded-xl border border-border bg-surface-solid p-3 shadow-lg ${drawerOpen ? 'flex' : 'hidden'}`}
            >
              {left}
            </div>
          ) : (
            <section aria-label={t('site.editor.outlineArea')} className="flex min-h-0 flex-col gap-3">{left}</section>
          )}
          <section aria-label={t('site.editor.previewArea')} className="min-h-0 min-w-0">{preview}</section>
          <section aria-label={t('site.editor.settingsArea')} className="flex min-h-0 min-w-0 flex-col">{side}</section>
        </div>
      )}

      {revisionsOpen && (
        <RevisionsPanel
          pageId={page.id}
          currentRevision={page.revision}
          dirty={ed.dirty}
          canEdit={can.edit}
          onClose={() => setRevisionsOpen(false)}
          onLoad={snapshot => {
            ed.loadSnapshot(snapshot);
            setSettingsOn(false);
            notify(t('site.editor.loaded'), 'success');
          }}
          onRestored={restored => {
            setRevisionsOpen(false);
            onReplaced(restored);
          }}
        />
      )}
      {nameDialog && (
        <PartNameDialog
          title={t(`site.library.${nameDialog.kind}.dialog`)}
          submitLabel={t('site.library.save')}
          initial={nameDialog.initial}
          onClose={() => setNameDialog(null)}
          onSubmit={submitName}
        />
      )}
      {dialog}
    </div>
  );
}
