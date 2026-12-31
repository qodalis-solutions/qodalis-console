import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { catalog as bundledCatalog, type Catalog, type CollectionInfo, type Refs, type SiteBundle } from '@qodalis/site-engine';
import { EmptyState, ErrorState, SkeletonText, Tabs, tabId, useApi, useAsync, useConfirm, useConsole, useIsPhone, useLiveReload, useSiteBuilderExtensions } from '@qodalis/console-kit';
import { errorBody, getCatalog, getDraftBundle, getPart, getSite, type Part, type Site } from '../api';
import { useI18n } from '../i18n';
import { useErrorText } from '../errors';
import { invalidateSiteData, useSiteData } from '../pickers/data';
import { nameProblem, partDenied } from '../partsView';
import { abilities, designPath, type Abilities } from '../siteView';
import { BUTTON, INPUT } from '../ui';
import AdvancedTab from './AdvancedTab';
import BlockForm from './BlockForm';
import { applyBuilderExtensions } from './builderExtensions';
import { usePacks } from './usePacks';
import BlockLibrary from './BlockLibrary';
import EditorToolbar from './EditorToolbar';
import LeftTabs from './LeftTabs';
import Outline, { type OutlineActions } from './Outline';
import PreviewPane from './PreviewPane';
import RightPanelHeader from './RightPanelHeader';
import StyleTab from './StyleTab';
import { defaultZoom, parseZoom, readSession, reveal, saveState, toggled, writeSession, type Zoom } from './layoutModel';
import { findBlock, setStyle, updateSettings, type Device } from './model';
import { MediaPickerHost } from './pickMedia';
import { backTarget, partAsPage, partCatalog } from './partEditorModel';
import { partContextOf } from './partPreview';
import { overridesOf } from './styleModel';
import { useEditor } from './useEditor';
import { useSavePart } from './useSavePart';
import type { CanvasActions, CanvasApi } from './canvas/Canvas';

const ZOOM_KEY = 'site.editor.zoom';
const RIGHT_TAB_KEY = 'site.editor.rightTab';
type LeftTab = 'layers' | 'blocks';
type RightTab = 'content' | 'style' | 'advanced';
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const OVERLAY = '[role="menu"], [role="listbox"], [role="dialog"], [data-canvas-popup], [role="combobox"][aria-expanded="true"], button[aria-haspopup][aria-expanded="true"]';

function Notice({ tone = 'info', children, action }: { tone?: 'info' | 'warning'; children: ReactNode; action?: ReactNode }) {
  const color = tone === 'warning' ? 'border-warning/40 bg-warning/10 text-warning' : 'border-info/40 bg-info/10 text-info';
  return (
    <div role={tone === 'info' ? 'status' : 'alert'} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${color}`}>
      <div className="min-w-0 break-words">{children}</div>
      {action && <div className="flex gap-2">{action}</div>}
    </div>
  );
}

/**
 * The part editor (`/<site>/parts/<part>`, optionally `?back=<address>`): the page editor's canvas for a header, footer, shared block,
 * saved block or page template. It loads the part, the site, the catalogue and the draft bundle (the preview is the neutral shell of
 * the engine around the part), then shows the editor.
 */
export default function PartEditor({ siteId, partId, back }: { siteId: string; partId: string; back: string | null }) {
  const { t } = useI18n();
  const api = useApi();
  const { hasPermission, navigate } = useConsole();
  const can = useMemo(() => abilities(hasPermission), [hasPermission]);
  const partLoad = useAsync(async () => {
    try {
      return { part: await getPart(api, partId) };
    } catch (err) {
      if (errorBody(err)?.status === 404) return { part: null };
      throw err;
    }
  }, [api, partId]);
  const siteLoad = useAsync(() => getSite(api, siteId), [api, siteId]);
  const catalogLoad = useAsync<Catalog>(() => getCatalog(api, siteId).catch(() => bundledCatalog), [api, siteId]);
  const bundleLoad = useAsync(async () => (await getDraftBundle(api, siteId)).bundle, [api, siteId]);
  const [reloaded, setReloaded] = useState<{ part: Part; key: number } | null>(null);
  const goBack = (kind?: string) => navigate(backTarget(back, designPath(siteId, kind)));

  const failure = partLoad.error ?? siteLoad.error ?? catalogLoad.error;
  if (failure) {
    return (
      <div className="space-y-3 p-4 sm:p-6">
        <ErrorState error={failure} onRetry={() => { partLoad.refetch(); siteLoad.refetch(); catalogLoad.refetch(); }} />
        <button type="button" className={BUTTON} onClick={() => goBack()}>{t('site.design.partEditorBack')}</button>
      </div>
    );
  }
  const part = reloaded?.part ?? partLoad.data?.part;
  if (!partLoad.data || !siteLoad.data || !catalogLoad.data) {
    return <div className="p-4 sm:p-6"><SkeletonText lines={6} label={t('site.editor.loading')} /></div>;
  }
  if (!part || part.siteId !== siteId) {
    return (
      <div className="p-4 sm:p-6">
        <EmptyState
          message={t('site.design.partNotFound')}
          detail={t('site.design.partNotFoundHint')}
          action={<button type="button" className={BUTTON} onClick={() => goBack()}>{t('site.design.partEditorBack')}</button>}
        />
      </div>
    );
  }
  return (
    <PartShell
      key={`${part.id}:${reloaded?.key ?? 0}`}
      site={siteLoad.data}
      part={part}
      catalog={catalogLoad.data}
      can={can}
      bundle={bundleLoad.data}
      bundleError={bundleLoad.error}
      refreshBundle={() => void bundleLoad.refresh()}
      retryBundle={bundleLoad.refetch}
      onBack={goBack}
      fromPage={!!back && backTarget(back, '') !== ''}
      onReplaced={next => setReloaded(prev => ({ part: next, key: (prev?.key ?? 0) + 1 }))}
    />
  );
}

interface ShellProps {
  site: Site;
  part: Part;
  catalog: Catalog;
  can: Abilities;
  bundle: SiteBundle | null;
  bundleError: string | null;
  refreshBundle: () => void;
  retryBundle: () => void;
  onBack: (kind?: string) => void;
  /** Opened from a page's editor: the way back leads there. */
  fromPage: boolean;
  onReplaced: (part: Part) => void;
}

function PartShell({ site, part: initial, catalog: serverCatalog, can, bundle, bundleError, refreshBundle, retryBundle, onBack, fromPage, onReplaced }: ShellProps) {
  const { t, blockTitle } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const phone = useIsPhone();
  const kind = initial.kind;
  // A header or footer is the site's design: it needs `site:design` as well as `site:edit`
  const denied = partDenied(can, kind);
  const readOnly = denied !== null;
  const extensions = useSiteBuilderExtensions();
  const { scriptPacks, disabledPacks } = usePacks();
  const { catalog, inspectors, packNames } = useMemo(() => applyBuilderExtensions(serverCatalog, extensions), [serverCatalog, extensions]);
  const editCatalog = useMemo(() => partCatalog(catalog, kind), [catalog, kind]);

  const media = useSiteData('media', site.id);
  const pages = useSiteData('pages', site.id);
  const forms = useSiteData('forms', site.id);
  const collections = useSiteData('collections', site.id);
  const texts = useSiteData('texts', site.id);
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
      itemPages: {},
    };
  }, [media.data, pages.data, forms.data, collections.data, collections.error, site.theme.palette]);

  const asPage = useMemo(() => partAsPage(initial), [initial]);
  const context = useMemo(() => partContextOf(kind), [kind]);
  const ed = useEditor({ page: asPage, catalog: editCatalog, validationCatalog: catalog, refs, home: true, readOnly, context });
  const { page } = ed;
  // The assistant changed something: the part is read again and, when it differs from the part the editor shows now (saves included), replaces the editor, but never while it holds unsaved edits
  useLiveReload('site:*', () => {
    invalidateSiteData(site.id);
    refreshBundle();
    void getPart(api, initial.id).then(next => { if (next.updatedAt !== page.updatedAt) onReplaced(next); }, () => undefined);
  }, { paused: ed.dirty });

  const [device, setDevice] = useState<Device>('desktop');
  const [zoomChoice, setZoomChoice] = useState<Zoom | null>(() => parseZoom(readSession(ZOOM_KEY)));
  const zoom = zoomChoice ?? defaultZoom(device);
  const setZoom = useCallback((next: Zoom) => {
    setZoomChoice(next);
    writeSession(ZOOM_KEY, String(next));
  }, []);
  const [previewScale, setPreviewScale] = useState(1);
  const [leftTab, setLeftTab] = useState<LeftTab>('layers');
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
  const [partOn, setPartOn] = useState(false);
  const [tab, setTab] = useState<'outline' | 'preview' | 'settings'>('outline');
  const [formTick, setFormTick] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  // The media the pickers list belong in the preview at once
  const previewData = useMemo<SiteBundle | null>(() => {
    if (!bundle) return null;
    if (!media.data && !collections.data && !texts.data) return bundle;
    const fromList = Object.fromEntries((media.data ?? []).map(m => [m.id, { url: m.url, alt: m.alt, width: m.width, height: m.height, contentType: m.mime }]));
    const allowed = Object.fromEntries((collections.data ?? []).map(c => [c.id, { label: c.label, keyField: c.keyField, fields: c.fields }]));
    // the site's texts as the pickers know them (one just created or changed shows in the preview at once)
    const withTexts = texts.data ? { ...bundle.site, texts: Object.fromEntries(texts.data.map(x => [x.name, x.value])) } : bundle.site;
    return { ...bundle, site: withTexts, media: { ...bundle.media, ...fromList }, collections: { ...allowed, ...bundle.collections } };
  }, [bundle, media.data, collections.data, texts.data]);

  const showBlock = useCallback((id: string) => {
    ed.select(id);
    setPartOn(false);
  }, [ed.select]); // eslint-disable-line react-hooks/exhaustive-deps
  const showName = useCallback(() => {
    ed.select(null);
    setPartOn(true);
    setTab('settings');
    setTimeout(() => nameRef.current?.focus(), 0);
  }, [ed.select]); // eslint-disable-line react-hooks/exhaustive-deps
  const { save, saving, conflict, setConflict, keepMine } = useSavePart({
    ed,
    onSaved: refreshBundle,
    onNameError: showName,
    onBlockError: id => {
      showBlock(id);
      setTab('settings');
      setRightTab('content');
    },
  });

  useEffect(() => {
    if (!ed.dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [ed.dirty]);
  const leave = async () => {
    if (ed.dirty) {
      const ok = await confirm({ title: t('site.editor.leave.title'), message: t('site.design.leaveMessage'), confirmLabel: t('site.editor.leave.confirm'), cancelLabel: t('site.editor.leave.stay'), tone: 'danger' });
      if (!ok) return;
    }
    onBack(kind);
  };

  const focusForm = () => setFormTick(n => n + 1);
  useEffect(() => {
    if (formTick === 0) return;
    formRef.current?.querySelector<HTMLElement>('input:not([type="hidden"]):not(:disabled), textarea:not(:disabled), select:not(:disabled), button:not(:disabled)')?.focus();
  }, [formTick]);
  useEffect(() => {
    if (searchTick === 0) return;
    searchRef.current?.focus();
  }, [searchTick]);
  const focusSearch = useCallback(() => {
    setLeftTab('blocks');
    setSearchTick(n => n + 1);
  }, []);

  const [revealedFor, setRevealedFor] = useState<string | null>(null);
  if (ed.selectedId !== revealedFor) {
    setRevealedFor(ed.selectedId);
    if (ed.selectedId) setCollapsed(c => reveal(c, ed.doc, ed.selectedId!));
  }
  const foldRow = useCallback((id: string, fold: boolean) => setCollapsed(c => toggled(c, id, fold)), []);

  const { select, remove, duplicate, moveBy, nest, unnest, toggleHide, copy, paste, drop, add, addAt } = ed;
  const actions = useMemo<OutlineActions>(() => ({
    select: id => {
      select(id);
      setPartOn(false);
    },
    edit: id => {
      select(id);
      setPartOn(false);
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
        setPartOn(false);
      }
      setTab('outline');
      focusSearch();
    },
    drop,
    hover: setLayerHover,
  }), [select, remove, duplicate, moveBy, nest, unnest, toggleHide, copy, paste, drop, notify, t, chooseRightTab, focusSearch]);

  const canvasApi = useRef<CanvasApi | null>(null);
  const editDoc = ed.editDoc;
  const canvasActions = useMemo<CanvasActions>(() => ({
    select: id => {
      select(id, 'preview');
      setPartOn(false);
      if (phone) setTab('settings');
    },
    selectPage: () => {
      select(null);
      setPartOn(true);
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
      if (addAt(type, target)) setPartOn(false);
    },
    setSettings: (id, patch) => editDoc(d => updateSettings(d, id, patch)),
  }), [select, actions, addAt, phone, editDoc]);

  const addBlock = (type: string) => {
    const id = add(type);
    if (!id) return;
    setPartOn(false);
    setTab('settings');
    chooseRightTab('content');
    focusForm();
  };

  // --- Save: off while saving, nothing changed or something is invalid (the name included)
  const nameError = nameProblem(ed.draft.title);
  const nameText = ed.serverFields.title ?? (nameError === 'required' ? t('site.design.nameRequired') : nameError === 'too_long' ? t('site.design.nameTooLong') : null);
  const invalid = ed.invalid || !!nameError;
  const saveOff = readOnly
    ? (denied === 'design' ? t('site.design.needsDesign') : t('site.design.needsEdit'))
    : saving ? t('site.editor.saving') : !ed.dirty ? t('site.editor.nothingToSave') : invalid ? t('site.editor.fixFirst') : null;

  const reload = async () => {
    try {
      onReplaced(await getPart(api, page.id));
    } catch (err) {
      notify(errorText(err), 'error');
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest('[role="dialog"]')) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const typing = !!el.closest(TYPING);
    if (e.key === 'Escape' && el.closest(OVERLAY)) return;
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

  const selected = ed.selectedId ? findBlock(ed.doc, ed.selectedId) : undefined;
  const definition = selected ? editCatalog.blocks.find(b => b.type === selected.block.type) ?? catalog.blocks.find(b => b.type === selected.block.type) : undefined;
  const showPart = partOn || !selected;
  const pageInfo = useMemo(() => ({ id: page.id, kind: 'page' as const, itemCollection: null }), [page.id]);
  const kindName = t(`site.design.kind.${kind}`);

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
          catalog={editCatalog}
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
      <BlockLibrary catalog={editCatalog} packNames={packNames} disabledPacks={disabledPacks} doc={ed.doc} selectedId={ed.selectedId} onAdd={addBlock} pageKind="page" searchRef={searchRef} onDragStart={(type, x, y) => canvasApi.current?.startLibraryDrag(type, x, y)} />
    </div>
  );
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
        bundle={previewData}
        pageInfo={pageInfo}
        bundleError={bundleError}
        onRetry={retryBundle}
        pageId={page.id}
        draft={ed.draft}
        part={{ id: page.id, kind, name: ed.draft.title, placeholder: t('site.design.shellText') }}
        device={phone ? 'desktop' : device}
        zoom={phone ? 100 : zoom}
        onScale={setPreviewScale}
        selectedId={ed.selectedId}
        scrollToSelected={ed.selectedFrom === 'outline'}
        canvas={{ doc: ed.doc, catalog: editCatalog, rows: ed.rows, readOnly, canPaste: ed.clipboardCount > 0, actions: canvasActions, apiRef: canvasApi, hoveredId: layerHover, onHover: setCanvasHover , scriptPacks }}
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
          <BlockForm key={selected.block.id} siteId={site.id} block={selected.block} definition={definition} inspector={inspectors.get(selected.block.type)} errors={ed.selectedErrors} issues={ed.selectedIssues} page={pageInfo} onChange={patch => ed.editSettings(selected.block.id, patch)} disabled={readOnly} hideHeader noActions />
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
          <AdvancedTab key={selected.block.id} siteId={site.id} block={selected.block} definition={definition} errors={ed.selectedErrors} page={pageInfo} onChange={patch => ed.editSettings(selected.block.id, patch)} onHideOnChange={hideOn => ed.setHideOn(selected.block.id, hideOn)} disabled={readOnly} hideHeader />
        )}
      </div>
    </div>
  ) : null;
  const side = showPart ? (
    <div data-testid="right-panel" className="min-h-0 flex-1 overflow-y-auto pr-1">
      <RightPanelHeader title={kindName} subtitle={ed.draft.title || undefined} badge={readOnly ? t('site.canvas.right.readOnly') : undefined} />
      <div ref={formRef} className="space-y-4 pt-1">
        {!selected && !readOnly && <p className="text-xs text-subtle" data-testid="select-hint">{t('site.editor.selectHint')}</p>}
        <div className="space-y-1">
          <label htmlFor="part-name" className="text-xs font-medium text-heading">{t('site.design.name')}</label>
          <input
            id="part-name"
            ref={nameRef}
            className={INPUT}
            value={ed.draft.title}
            disabled={readOnly}
            autoComplete="off"
            aria-invalid={!!nameText}
            aria-describedby="part-name-hint"
            onChange={e => ed.editDraft({ title: e.target.value }, 'part:name')}
          />
          {nameText ? <p id="part-name-hint" role="alert" className="text-xs text-error">{nameText}</p> : <p id="part-name-hint" className="text-xs text-muted">{t('site.design.nameHint')}</p>}
        </div>
        <p className="text-xs text-muted">{t(`site.design.partHint.${kind}`)}</p>
      </div>
    </div>
  ) : blockForm ?? (selected ? <Notice tone="warning">{t('site.editor.unknownBlock', { type: selected.block.type })}</Notice> : null);

  return (
    <div data-testid="part-editor" data-kind={kind} className="flex flex-col gap-3 p-4 sm:p-6 lg:h-dvh lg:pb-14" onKeyDown={onKeyDown}>
      <EditorToolbar
        title={ed.draft.title}
        kindLabel={kindName}
        settingsLabel={t('site.design.partSettings')}
        backLabel={fromPage ? t('site.design.partEditorBackToPage') : t('site.design.partEditorBack')}
        dirty={ed.dirty}
        readOnly={readOnly}
        canUndo={ed.canUndo}
        canRedo={ed.canRedo}
        device={device}
        overrides={selected ? overridesOf(selected.block) : undefined}
        showDevices={!phone}
        zoom={zoom}
        scale={previewScale}
        fullscreen={false}
        saveState={saveState({ saving, dirty: ed.dirty, invalid })}
        settingsOn={showPart}
        canPublish={false}
        saving={saving}
        publishing={false}
        saveOff={saveOff}
        viewUrl={null}
        onBack={() => void leave()}
        onUndo={ed.undo}
        onRedo={ed.redo}
        onDevice={setDevice}
        onZoom={setZoom}
        onFullscreen={() => undefined}
        onSettings={() => {
          if (showPart && selected) setPartOn(false);
          else showName();
          setTab('settings');
        }}
        onSave={() => void save()}
      />
      {readOnly && <Notice>{denied === 'design' ? t('site.design.readOnlyDesign') : t('site.editor.readOnly')}</Notice>}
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
          {t('site.design.partConflict')}
        </Notice>
      )}

      {phone ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <Tabs
            idPrefix="ed"
            label={t('site.editor.areas')}
            active={tab}
            onChange={id => setTab(id as typeof tab)}
            tabs={[{ id: 'outline', label: t('site.editor.tab.outline') }, { id: 'preview', label: t('site.editor.tab.preview') }, { id: 'settings', label: t('site.editor.tab.settings') }]}
          />
          <div role="tabpanel" aria-labelledby={tabId('ed', tab)} className="flex min-h-0 flex-1 flex-col gap-3">
            {tab === 'outline' && left}
            {tab === 'preview' && preview}
            {tab === 'settings' && side}
          </div>
        </div>
      ) : (
        <div data-testid="editor-grid" className="relative grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[18rem_minmax(0,1fr)_22rem] lg:grid-rows-[minmax(0,1fr)]">
          <section aria-label={t('site.editor.outlineArea')} className="flex min-h-0 flex-col gap-3">{left}</section>
          <section aria-label={t('site.editor.previewArea')} className="min-h-0 min-w-0">{preview}</section>
          <section aria-label={t('site.editor.settingsArea')} className="flex min-h-0 min-w-0 flex-col">{side}</section>
        </div>
      )}
      {dialog}
    </div>
  );
}
