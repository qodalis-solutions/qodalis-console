import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { catalog as bundledCatalog, type Catalog, type CollectionInfo, type Refs, type SiteBundle } from '@qodalis/site-engine';
import { EmptyState, ErrorState, SkeletonText, Tabs, tabId, useApi, useAsync, useConfirm, useConsole, useIsPhone } from '@qodalis/console-kit';
import { errorBody, getCatalog, getDraftBundle, getPage, getSite, isCode, type Page, type Site, type SiteInfo } from '../api';
import { useSiteInfo } from '../hooks';
import { useI18n } from '../i18n';
import { useErrorText } from '../errors';
import { publishSite } from '../publish';
import { useSiteData } from '../pickers/data';
import { abilities, pageUrl, sitePath, type Abilities } from '../siteView';
import { BUTTON } from '../ui';
import BlockForm from './BlockForm';
import BlockLibrary from './BlockLibrary';
import EditorToolbar from './EditorToolbar';
import { findBlock, type Device } from './model';
import Outline, { type OutlineActions } from './Outline';
import PageForm from './PageForm';
import PreviewDataBar from './PreviewDataBar';
import PreviewPane from './PreviewPane';
import type { CanvasActions, CanvasApi } from './canvas/Canvas';
import { collectionsUsed, previewData, useSampleRows } from './sampleRows';
import RevisionsPanel from './RevisionsPanel';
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
  const catalogLoad = useAsync<Catalog>(() => getCatalog(api).catch(() => bundledCatalog), [api]);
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

function EditorShell({ site, info, page: initialPage, catalog, can, bundle, bundleError, refreshBundle, retryBundle, onReplaced }: ShellProps) {
  const { t } = useI18n();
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
      ...(known ? { collections: known } : {}),
      itemPages: Object.fromEntries(pages.data.filter(p => p.kind === 'item' && p.itemCollection).map(p => [p.id, p.itemCollection as string])),
    };
  }, [media.data, pages.data, forms.data, collections.data, collections.error]);
  const home = initialPage.id === site.homePageId;
  const ed = useEditor({ page: initialPage, catalog, refs, home, readOnly });
  const { page } = ed;

  const [device, setDevice] = useState<Device>('desktop');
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
    if (!media.data && !collections.data) return bundle;
    const fromList = Object.fromEntries((media.data ?? []).map(m => [m.id, { url: m.url, alt: m.alt, width: m.width, height: m.height, contentType: m.contentType }]));
    // The collections the site may use belong in the bundle too (the one just allowed, or chosen in a list)
    const allowed = Object.fromEntries((collections.data ?? []).map(c => [c.id, { label: c.label, keyField: c.keyField, fields: c.fields }]));
    return { ...bundle, media: { ...bundle.media, ...fromList }, collections: { ...allowed, ...bundle.collections } };
  }, [bundle, media.data, collections.data]);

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
  const { save, saving, conflict, setConflict, keepMine } = useSavePage({
    ed,
    onSaved: refreshBundle,
    onFieldError: showSettings,
    onBlockError: id => {
      showBlock(id);
      setTab('settings');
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

  // --- Outline and library
  const focusForm = () => setFormTick(n => n + 1);
  useEffect(() => {
    if (formTick === 0) return;
    formRef.current?.querySelector<HTMLElement>(FIRST_CONTROL)?.focus();
  }, [formTick]);

  const { select, remove, duplicate, moveBy, nest, unnest, toggleHide, copy, paste, drop, add, addAt } = ed;
  const actions = useMemo<OutlineActions>(() => ({
    select: id => {
      select(id);
      setSettingsOn(false);
    },
    edit: id => {
      select(id);
      setSettingsOn(false);
      setTab('settings');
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
      searchRef.current?.focus();
    },
    drop,
  }), [select, remove, duplicate, moveBy, nest, unnest, toggleHide, copy, paste, drop, notify, t]);

  // The canvas: the same actions, with the selection coming from the preview (the form shows at once on a phone)
  const canvasApi = useRef<CanvasApi | null>(null);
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
  }), [select, actions, addAt, phone]);

  const addBlock = (type: string) => {
    const id = add(type);
    if (!id) return;
    setSettingsOn(false);
    setTab('settings');
    focusForm();
  };

  // --- Save
  const saveOff = saving ? t('site.editor.saving') : !ed.dirty ? t('site.editor.nothingToSave') : ed.invalid ? t('site.editor.fixFirst') : null;
  const saveAndPublish = async () => {
    if (ed.dirty && !(await save())) return;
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
      searchRef.current?.focus();
    }
  };

  // --- Panels
  const selected = ed.selectedId ? findBlock(ed.doc, ed.selectedId) : undefined;
  const definition = selected ? catalog.blocks.find(b => b.type === selected.block.type) : undefined;
  const showPage = settingsOn || !selected;
  const live = page.state !== 'draft' || page.publishedRevision !== null;
  const titleError = ed.errors.title;
  const slugError = ed.errors.slug;

  const outline = (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-heading">{t('site.outline.title')}</h3>
        <span className="text-xs text-subtle">{t('site.outline.count', { count: ed.rows.length })}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        <Outline doc={ed.doc} rows={ed.rows} catalog={catalog} selectedId={ed.selectedId} errored={ed.errored} readOnly={readOnly} canPaste={ed.clipboardCount > 0} actions={actions} />
      </div>
    </div>
  );
  const library = readOnly ? null : (
    <div className="flex max-h-[45%] min-h-[11rem] shrink-0 flex-col border-t border-border pt-3 max-lg:max-h-none">
      <BlockLibrary catalog={catalog} doc={ed.doc} selectedId={ed.selectedId} onAdd={addBlock} pageKind={pageInfo.kind} searchRef={searchRef} onDragStart={(type, x, y) => canvasApi.current?.startLibraryDrag(type, x, y)} />
    </div>
  );
  const preview = (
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
      selectedId={ed.selectedId}
      scrollToSelected={ed.selectedFrom === 'outline'}
      canvas={{ doc: ed.doc, catalog, rows: ed.rows, readOnly, canPaste: ed.clipboardCount > 0, actions: canvasActions, apiRef: canvasApi }}
    />
  );
  const side = (
    <div ref={formRef} className="min-h-0 overflow-y-auto pr-1">
      {showPage ? (
        <div className="space-y-3">
          {!selected && !readOnly && <p className="rounded-lg border border-border bg-control px-3 py-2 text-xs text-muted">{t('site.editor.selectHint')}</p>}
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
          />
        </div>
      ) : selected && definition ? (
        <BlockForm
          key={selected.block.id}
          siteId={site.id}
          block={selected.block}
          definition={definition}
          errors={ed.selectedErrors}
          issues={ed.selectedIssues}
          page={pageInfo}
          onChange={patch => ed.editSettings(selected.block.id, patch)}
          onHideOnChange={hideOn => ed.setHideOn(selected.block.id, hideOn)}
          disabled={readOnly}
        />
      ) : selected ? (
        <Notice tone="warning">{t('site.editor.unknownBlock', { type: selected.block.type })}</Notice>
      ) : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-3 p-4 sm:p-6 lg:h-dvh lg:pb-14" onKeyDown={onKeyDown}>
      <EditorToolbar
        title={ed.draft.title}
        state={page.state}
        dirty={ed.dirty}
        readOnly={readOnly}
        canUndo={ed.canUndo}
        canRedo={ed.canRedo}
        device={device}
        showDevices={!phone}
        settingsOn={showPage}
        canPublish={can.publish}
        saving={saving}
        publishing={publishing}
        saveOff={saveOff}
        viewUrl={page.state !== 'draft' ? pageUrl(site, page) : null}
        onBack={() => void leave(sitePath(site.id))}
        onUndo={ed.undo}
        onRedo={ed.redo}
        onDevice={setDevice}
        onSettings={() => {
          if (settingsOn || !selected) {
            setSettingsOn(false);
            if (!selected) setSettingsOn(true);
          } else setSettingsOn(true);
          setTab('settings');
        }}
        onRevisions={() => setRevisionsOpen(true)}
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
            {tab === 'outline' && <>{outline}{library}</>}
            {tab === 'preview' && preview}
            {tab === 'settings' && side}
          </div>
        </div>
      ) : (
        <div className="grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[18rem_minmax(0,1fr)_22rem] lg:grid-rows-[minmax(0,1fr)]">
          <section aria-label={t('site.editor.outlineArea')} className="flex min-h-0 flex-col gap-3">{outline}{library}</section>
          <section aria-label={t('site.editor.previewArea')} className="min-h-0 min-w-0">{preview}</section>
          <section aria-label={t('site.editor.settingsArea')} className="min-h-0 min-w-0">{side}</section>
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
      {dialog}
    </div>
  );
}
