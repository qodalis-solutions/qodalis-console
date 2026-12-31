import { useEffect, useMemo, useState } from 'react';
import { templates, type PageTemplate } from '@qodalis/site-engine';
import {
  Badge, ContextMenu, EmptyState, ErrorState, FormDialog, FormField, SearchBox, Select, SelectField, SkeletonText, Tree, custom, integer, maxLength, required,
  useApi, useAsync, useConfirm, useConsole, useForm, type DropdownMenuItem, type TreeNode,
} from '@qodalis/console-kit';
import {
  PAGE_LAYOUTS, PAGE_STATES, createPage, deletePage, duplicatePage, getAllDataCollections, errorBody, getAllPages, getPage, getPart, isCode, movePage, updatePage,
  type DataCollection, type PageKind, type PageLayout, type PageState, type PageSummary,
} from './api';
import {
  buildPageTree, displayPath, filterPages, isFiltering, isItemPage, itemPageUnder, itemPattern, parentChoices, parentIds, reservedSlug, stateTone, validSlug, type PageNode,
} from './pagesView';
import AddFromThemeDialog from './AddFromThemeDialog';
import { useI18n } from './i18n';
import { hasField, useErrorText } from './errors';
import { useSiteData } from './pickers/data';
import PublishDialog from './PublishDialog';
import { publishSite } from './publish';
import { editorPath, isLive } from './siteView';
import { pageHref } from './addressView';
import { relativeTime } from './timeView';
import type { TabProps } from './SitePanel';
import { BUTTON, INPUT, LINK, PRIMARY_BUTTON, RowActions } from './ui';
import { ListToolbar, Screen } from './layout';

const ROOT = '@root';
/** An error for the confirm dialog to show (its message) that keeps the original as its cause. */
const failure = (message: string, cause: unknown) => Object.assign(new Error(message), { cause });
type Dialog =
  | { kind: 'add' }
  | { kind: 'theme' }
  | { kind: 'rename'; page: PageSummary }
  | { kind: 'move'; page: PageSummary }
  | { kind: 'publish'; initialPageId?: string };

/**
 * The Pages tab: the page tree (every page of the site is loaded; a site has at most 2000) with its state, a search
 * (`?q=`) and a state filter (`?state=`) that show the matches as a flat list, and the actions of a page: edit, rename,
 * move, duplicate, delete, publish and unpublish.
 */
export default function PagesTab({ site, info, can, params, go, reloadSite, status, open: openSection }: TabProps) {
  const { t, formatDate, locale } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { navigate, notify } = useConsole();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const q = params.get('q') ?? '';
  const stateParam = params.get('state') ?? '';
  const state = (PAGE_STATES as string[]).includes(stateParam) ? (stateParam as PageState) : '';
  const pagesLoad = useAsync(() => getAllPages(api, site.id), [api, site.id]);
  // `?new=1` (from the Overview's "Add page") opens the dialog once; the key is dropped at once so a reload does not open it again
  const [dialog, setDialog] = useState<Dialog | null>(() => (can.edit && params.get('new') === '1' ? { kind: 'add' } : null));
  useEffect(() => {
    if (params.get('new')) go({ new: undefined });
    // only on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [open, setOpen] = useState<Set<string> | null>(null);
  const [menu, setMenu] = useState<{ page: PageSummary; point: { x: number; y: number } } | null>(null);

  const pages = useMemo(() => pagesLoad.data ?? [], [pagesLoad.data]);
  const hasItemPages = pages.some(isItemPage);
  // the labels of the collections of the item pages (the id is shown while they load or when they cannot be read)
  const collectionsLoad = useAsync(() => (hasItemPages ? getAllDataCollections(api, site.id) : Promise.resolve([] as DataCollection[])), [api, site.id, hasItemPages]);
  const collectionLabels = useMemo(() => new Map((collectionsLoad.data ?? []).map(c => [c.id, c.label])), [collectionsLoad.data]);
  const filtering = isFiltering({ q, state });
  const expanded = open ?? parentIds(pages);
  const selectedPage = pages.find(p => p.id === selected);

  const changed = () => {
    void pagesLoad.refresh();
    reloadSite();
  };
  const openEditor = (page: PageSummary) => navigate(editorPath(site.id, page.id));

  const duplicate = async (page: PageSummary) => {
    try {
      const copy = await duplicatePage(api, page.id);
      notify(t('site.pages.duplicate.done', { title: copy.title }), 'success');
      setSelected(copy.id);
      changed();
    } catch (err) {
      notify(`${t('site.pages.duplicate.failed')}: ${errorText(err)}`, 'error');
    }
  };

  const remove = (page: PageSummary) =>
    void confirm({
      title: t('site.pages.delete.title', { title: page.title }),
      message: t('site.pages.delete.message'),
      confirmLabel: t('site.pages.delete.confirm'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deletePage(api, page.id);
        } catch (err) {
          if (isCode(err, 'has_children', 409)) throw failure(t('site.pages.delete.hasChildren'), err);
          if (isCode(err, 'published', 409)) throw failure(t('site.pages.delete.published'), err);
          throw failure(`${t('site.pages.delete.failed')}: ${errorText(err)}`, err);
        }
        notify(t('site.pages.delete.done'), 'success');
        if (selected === page.id) setSelected(undefined);
        changed();
      },
    });

  const unpublish = (page: PageSummary) =>
    void confirm({
      title: t('site.pages.unpublish.title', { title: page.title }),
      message: t('site.pages.unpublish.message'),
      confirmLabel: t('site.pages.unpublish'),
      onConfirm: async () => {
        try {
          const version = await publishSite(api, info, site.id, { publish: [], unpublish: [page.id] });
          notify(t('site.pages.unpublish.done', { number: version.number }), 'success');
          changed();
        } catch (err) {
          throw failure(`${t('site.pages.unpublish.failed')}: ${errorText(err)}`, err);
        }
      },
    });

  const isHome = (page: PageSummary) => page.id === site.homePageId;
  const live = isLive(site);

  /** The actions of a page: Edit is the button, the others are in the "more" menu. */
  const actionsOf = (page: PageSummary): { primary: DropdownMenuItem; more: DropdownMenuItem[] } => {
    const home = isHome(page);
    const more: DropdownMenuItem[] = [];
    if (can.edit) {
      more.push({ key: 'rename', label: t('site.pages.rename'), onSelect: () => setDialog({ kind: 'rename', page }) });
      more.push({ key: 'move', label: t('site.pages.move'), onSelect: () => setDialog({ kind: 'move', page }), disabled: home, title: home ? t('site.pages.homeLocked') : undefined });
      more.push({ key: 'duplicate', label: t('site.pages.duplicate'), onSelect: () => void duplicate(page), disabled: page.kind === 'item', title: page.kind === 'item' ? t('site.pages.duplicate.itemPage') : undefined });
    }
    if (can.publish) {
      if (page.state === 'draft' || page.state === 'changed') more.push({ key: 'publish', label: t('site.pages.publish'), onSelect: () => setDialog({ kind: 'publish', initialPageId: page.id }) });
      if (page.state === 'published' || page.state === 'changed') more.push({ key: 'unpublish', label: t('site.pages.unpublish'), onSelect: () => unpublish(page) });
    }
    if (live && page.state !== 'draft' && !isItemPage(page)) {
      more.push({ key: 'view', label: t('site.pages.view'), onSelect: () => void window.open(pageHref(site, page.path, window.location.origin), '_blank', 'noopener,noreferrer') });
    }
    if (can.edit) {
      more.push({ key: 'delete', label: t('site.pages.delete'), tone: 'danger', onSelect: () => remove(page), disabled: home, title: home ? t('site.pages.homeLocked') : undefined });
    }
    return { primary: { key: 'edit', label: t('site.pages.edit'), onSelect: () => openEditor(page) }, more };
  };

  const toNode = (page: PageSummary, children: TreeNode[] | undefined): TreeNode => {
    const home = page.id === site.homePageId;
    const visible = isLive(site) && page.state !== 'draft' && !isItemPage(page);
    const when = relativeTime(page.updatedAt, Date.now(), locale);
    return {
      id: page.id,
      label: page.title || t('site.pages.home'),
      icon: home ? <span aria-hidden="true" title={t('site.pages.homeIcon')}>⌂</span> : undefined,
      detail: isItemPage(page) && page.itemCollection ? collectionLabels.get(page.itemCollection) ?? page.itemCollection : undefined,
      badge: (
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
          {home && <Badge variant="info">{t('site.pages.homeBadge')}</Badge>}
          {isItemPage(page) && <Badge variant="info">{t('site.pages.itemBadge')}</Badge>}
          <span className="sm:hidden"><StateBadge state={page.state} /></span>
        </span>
      ),
      columns: (
        <>
          <span className="min-w-0 flex-1 truncate sm:w-56 sm:flex-none">
            {visible ? (
              <a
                href={pageHref(site, page.path, window.location.origin)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={e => e.stopPropagation()}
                aria-label={t('site.pages.openPage', { title: page.title || t('site.pages.home') })}
                className={`${LINK} text-xs font-mono`}
              >
                {displayPath(page)}
              </a>
            ) : (
              <span className="text-xs font-mono text-muted">{displayPath(page)}</span>
            )}
            {isItemPage(page) && page.itemCollection && <span className="ml-2 text-xs text-subtle sm:hidden">{collectionLabels.get(page.itemCollection) ?? page.itemCollection}</span>}
          </span>
          <span className="hidden w-28 shrink-0 sm:inline-flex"><StateBadge state={page.state} /></span>
          <time dateTime={page.updatedAt} title={formatDate(page.updatedAt)} className="shrink-0 text-right text-xs text-subtle sm:w-24">{when ?? formatDate(page.updatedAt)}</time>
        </>
      ),
      children,
      data: page,
    };
  };
  const nodes: TreeNode[] = useMemo(() => {
    const convert = (node: PageNode): TreeNode => toNode(node.page, node.children.length > 0 ? node.children.map(convert) : undefined);
    return filtering ? filterPages(pages, { q, state }).map(p => toNode(p, undefined)) : buildPageTree(pages, site.homePageId).map(convert);
    // toNode only depends on the translations and the collection labels
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, filtering, q, state, site.homePageId, t, collectionLabels]);

  const pageOf = (node: TreeNode) => node.data as PageSummary;
  const menuActions = menu ? actionsOf(menu.page) : null;

  return (
    <Screen width="list">
      <ListToolbar hint={!filtering && pagesLoad.data && pages.length <= 1 ? t('site.pages.onlyHome') : undefined}>
        {can.edit && <button type="button" className={PRIMARY_BUTTON} onClick={() => setDialog({ kind: 'add' })}>{t('site.pages.add')}</button>}
        {can.edit && <button type="button" className={BUTTON} onClick={() => setDialog({ kind: 'theme' })}>{t('site.pages.addFromTheme')}</button>}
        {can.publish && <button type="button" className={BUTTON} onClick={() => setDialog({ kind: 'publish' })} disabled={pagesLoad.data === null}>{t('site.pages.publishSite')}</button>}
        <SearchBox value={q} onApply={v => go({ q: v || undefined })} label={t('site.pages.search')} />
        <Select<string>
          label={t('site.pages.filter.state')}
          placeholder={t('site.pages.filter.state')}
          value={state || null}
          onChange={v => go({ state: v })}
          onClear={() => go({ state: undefined })}
          options={PAGE_STATES.map(s => ({ value: s, label: t(`site.pages.state.${s}`) }))}
        />
        {filtering && <button type="button" className={BUTTON} onClick={() => go({ q: undefined, state: undefined })}>{t('site.pages.filter.clear')}</button>}
      </ListToolbar>

      {pagesLoad.loading && !pagesLoad.data ? (
        <SkeletonText lines={5} label={t('site.pages.loading')} />
      ) : !pagesLoad.data ? (
        <ErrorState title={t('site.pages.loadFailed')} error={pagesLoad.error} onRetry={pagesLoad.refetch} />
      ) : nodes.length === 0 ? (
        <EmptyState message={t('site.pages.noMatch')} detail={t('site.pages.noMatchHint')} />
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-border bg-surface">
            <div aria-hidden="true" className="hidden h-10 items-center border-b border-border px-4 text-xs font-medium uppercase tracking-wide text-subtle sm:flex">
              <span className="min-w-0 flex-1 pl-[26px]">{t('site.canvas.page')}</span>
              <span className="flex shrink-0 items-center gap-3 pr-2">
                <span className="w-56">{t('site.pages.add.slug')}</span>
                <span className="w-28">{t('site.pages.filter.state')}</span>
                <span className="w-24 text-right">{t('site.design.updated')}</span>
              </span>
              <span className="w-36 shrink-0" />
            </div>
            <Tree
              variant="list"
              label={filtering ? t('site.pages.results') : t('site.pages.tree')}
              nodes={nodes}
              expanded={expanded}
              onToggle={(node, on) => setOpen(prev => {
                const next = new Set(prev ?? expanded);
                if (on) next.add(node.id);
                else next.delete(node.id);
                return next;
              })}
              selected={selected}
              onSelect={node => setSelected(node.id)}
              onActivate={node => openEditor(pageOf(node))}
              onContextMenu={(node, point) => {
                setSelected(node.id);
                setMenu({ page: pageOf(node), point });
              }}
              actionsLabel={t('site.pages.actionsHint')}
              renderActions={node => {
                const page = pageOf(node);
                const { primary, more } = actionsOf(page);
                return (
                  <RowActions
                    label={t('site.pages.actionsFor', { title: page.title })}
                    items={[{ key: primary.key, label: primary.label, ariaLabel: t('site.pages.editAria', { title: page.title }), onClick: () => primary.onSelect() }]}
                    overflow={more}
                  />
                );
              }}
            />
          </div>
          {selectedPage && (
            <div role="region" aria-label={t('site.pages.selected')} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
              <span className="text-heading font-medium">{selectedPage.title}</span>
              <span className="font-mono">{displayPath(selectedPage)}</span>
              {isItemPage(selectedPage) && <span>{t('site.pages.itemOf', { collection: selectedPage.itemCollection ? collectionLabels.get(selectedPage.itemCollection) ?? selectedPage.itemCollection : '' })}</span>}
              {live && selectedPage.state !== 'draft' && !isItemPage(selectedPage) && (
                <a className={LINK} href={pageHref(site, selectedPage.path, window.location.origin)} target="_blank" rel="noopener noreferrer">{t('site.pages.view')}</a>
              )}
            </div>
          )}
        </>
      )}

      {menu && menuActions && (
        <ContextMenu open point={menu.point} label={t('site.pages.menu', { title: menu.page.title })} onClose={() => setMenu(null)} items={[menuActions.primary, ...menuActions.more]} />
      )}
      {dialog?.kind === 'add' && (
        <AddPageDialog
          site={site}
          pages={pages}
          onClose={() => setDialog(null)}
          onCreated={page => {
            setDialog(null);
            changed();
            navigate(editorPath(site.id, page.id));
          }}
        />
      )}
      {dialog?.kind === 'theme' && (
        <AddFromThemeDialog
          site={site}
          onClose={() => setDialog(null)}
          onAdded={() => {
            setDialog(null);
            changed();
          }}
        />
      )}
      {dialog?.kind === 'rename' && (
        <RenameDialog
          page={dialog.page}
          home={isHome(dialog.page)}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            notify(t('site.pages.rename.done'), 'success');
            changed();
          }}
          onConflict={() => {
            setDialog(null);
            notify(t('site.pages.conflict'), 'error');
            changed();
          }}
        />
      )}
      {dialog?.kind === 'move' && (
        <MoveDialog
          page={dialog.page}
          pages={pages}
          homeId={site.homePageId}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            notify(t('site.pages.move.done'), 'success');
            changed();
          }}
        />
      )}
      {dialog?.kind === 'publish' && (
        <PublishDialog
          site={site}
          info={info}
          pages={pages}
          version={status.version}
          initialPageId={dialog.initialPageId}
          onOpenSection={openSection}
          onClose={() => setDialog(null)}
          onPublished={() => {
            setDialog(null);
            changed();
          }}
        />
      )}
      {confirmDialog}
    </Screen>
  );
}

function StateBadge({ state }: { state: PageState }) {
  const { t } = useI18n();
  // A page with changes since it was published is Published, with a second badge that says the live copy is older
  if (state === 'changed') {
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <Badge variant="success">{t('site.pages.state.published')}</Badge>
        <span title={t('site.pages.stateHint.changed')}><Badge variant="warning">{t('site.pages.unpublishedChanges')}</Badge></span>
      </span>
    );
  }
  return <Badge variant={stateTone(state)}>{t(`site.pages.state.${state}`)}</Badge>;
}

type Translate = ReturnType<typeof useI18n>['t'];
const slugProblem = (t: Translate, slug: string, topLevel: boolean) => {
  if (slug === '') return null;
  if (!validSlug(slug)) return t('site.pages.error.slug');
  if (topLevel && reservedSlug(slug)) return t('site.pages.error.slugReserved');
  return null;
};

type AddForm = {
  template: string;
  title: string;
  slug: string;
  parentId: string;
  layout: string;
  kind: PageKind;
  itemCollection: string;
};

function AddPageDialog({ site, pages, onClose, onCreated }: { site: TabProps['site']; pages: PageSummary[]; onClose: () => void; onCreated: (page: PageSummary) => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const choices = useMemo(() => parentChoices(pages, site.homePageId), [pages, site.homePageId]);
  // the site's own page templates (Design) are offered next to the built-in ones
  const savedTemplates = useSiteData('templateParts', site.id);
  const collections = useAsync(() => getAllDataCollections(api, site.id), [api, site.id]);
  // the collections an item page can show: the site may use them and each row has a key
  const itemCollections = useMemo(() => (collections.data ?? []).filter(c => c.allowed && !!c.keyField), [collections.data]);
  const parentOf = (parentId: string) => (parentId === ROOT ? null : parentId);
  const form = useForm<AddForm>({
    initial: { template: 'blank', title: '', slug: '', parentId: ROOT, layout: 'default', kind: 'page', itemCollection: '' },
    rules: {
      title: [required(), maxLength(200)],
      slug: custom<string, AddForm>((value, values) => slugProblem(t, value.trim(), values.parentId === ROOT)),
      parentId: custom<string, AddForm>((value, values) => (values.kind === 'item' && itemPageUnder(pages, parentOf(value)) ? t('site.errors.item_page_exists') : null)),
      itemCollection: custom<string, AddForm>((value, values) => (values.kind === 'item' && value === '' ? t('site.pages.add.collectionRequired') : null)),
    },
  });
  const labels = {
    title: t('site.pages.add.pageTitle'),
    slug: t('site.pages.add.slug'),
    parentId: t('site.pages.add.parent'),
    layout: t('site.pages.add.layout'),
    itemCollection: t('site.pages.add.collection'),
  };
  const item = form.values.kind === 'item';
  const template = templates.find(x => x.id === (item ? 'blank' : form.values.template)) ?? templates[0];
  const savedTemplateId = !item && form.values.template.startsWith(SAVED_PREFIX) ? form.values.template.slice(SAVED_PREFIX.length) : null;
  const parentTaken = item && !!itemPageUnder(pages, parentOf(form.values.parentId));
  const itemDisabled = collections.loading || itemCollections.length === 0;

  const save = async (values: AddForm) => {
    try {
      const slug = values.slug.trim();
      const document = savedTemplateId ? (await getPart(api, savedTemplateId)).document : template.document;
      const page = await createPage(api, site.id, {
        title: values.title.trim(),
        ...(slug ? { slug } : {}),
        parentId: parentOf(values.parentId),
        layout: values.layout as PageLayout,
        kind: values.kind,
        ...(values.kind === 'item' ? { itemCollection: values.itemCollection } : {}),
        document,
      });
      onCreated(page);
    } catch (err) {
      if (isCode(err, 'slug_taken', 409)) return void form.setServerError('slug', t('site.pages.error.slugTaken'));
      if (hasField(err) && ['title', 'slug', 'layout'].includes(errorBody(err)?.field ?? '')) throw err;
      return void form.setSubmitError(errorText(err));
    }
  };

  const parentOption = (id: string, label: string, description: string | undefined, level = 1) => {
    const taken = item && !!itemPageUnder(pages, parentOf(id));
    return { value: id, label: `${'– '.repeat(level - 1)}${label}`, description: taken ? t('site.pages.itemExists') : description, disabled: taken };
  };

  return (
    <FormDialog onClose={onClose} size="lg" title={t('site.pages.add.title')} form={form} onSubmit={save} labels={labels} submitLabel={t('site.pages.add.submit')}>
      <KindPicker
        value={form.values.kind}
        onChange={kind => form.setValue('kind', kind)}
        itemDisabled={itemDisabled}
        itemNote={collections.loading ? t('site.pages.add.kindLoading') : itemCollections.length === 0 ? t('site.pages.add.kindNoCollections') : undefined}
      />
      {item ? (
        <SelectField
          form={form}
          name="itemCollection"
          label={labels.itemCollection}
          required
          options={itemCollections.map(c => ({ value: c.id, label: c.label, description: c.source }))}
          hint={t('site.pages.add.collectionHint')}
        />
      ) : (
        <TemplatePicker value={form.values.template} onChange={id => form.setValue('template', id)} saved={savedTemplates.data ?? []} />
      )}
      <FormField form={form} name="title" label={labels.title} required>
        {p => <input {...p} className={INPUT} autoFocus autoComplete="off" />}
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField form={form} name="slug" label={labels.slug} hint={item ? t('site.pages.add.slugHintItem') : t('site.pages.add.slugHint')}>
          {p => <input {...p} className={`${INPUT} font-mono`} autoComplete="off" spellCheck={false} />}
        </FormField>
        <SelectField form={form} name="layout" label={labels.layout} options={PAGE_LAYOUTS.map(l => ({ value: l, label: t(`site.pages.layout.${l}`) }))} />
      </div>
      <SelectField
        form={form}
        name="parentId"
        label={labels.parentId}
        options={[parentOption(ROOT, t('site.pages.add.topLevel'), undefined), ...choices.map(c => parentOption(c.page.id, c.page.title, c.page.path, c.level))]}
        hint={parentTaken ? t('site.errors.item_page_exists') : undefined}
      />
      {item && (
        <p className="text-xs text-muted" data-testid="item-address">
          {t('site.pages.add.itemAddress', { pattern: itemPattern(pages, parentOf(form.values.parentId)) })}
        </p>
      )}
    </FormDialog>
  );
}

/** Ordinary page or item page (one page for every row of a collection), as two radio cards. */
function KindPicker({ value, onChange, itemDisabled, itemNote }: { value: PageKind; onChange: (kind: PageKind) => void; itemDisabled: boolean; itemNote?: string }) {
  const { t } = useI18n();
  const kinds: PageKind[] = ['page', 'item'];
  return (
    <fieldset className="space-y-1">
      <legend className="text-xs text-muted mb-1">{t('site.pages.add.kind')}</legend>
      <div role="radiogroup" aria-label={t('site.pages.add.kind')} className="grid gap-2 sm:grid-cols-2">
        {kinds.map(kind => {
          const disabled = kind === 'item' && itemDisabled;
          return (
            <label
              key={kind}
              className={`flex flex-col gap-0.5 p-2.5 rounded-lg border transition-colors focus-within:ring-2 focus-within:ring-primary ${disabled ? 'opacity-60 cursor-not-allowed border-border bg-control' : 'cursor-pointer'} ${value === kind ? 'border-primary bg-primary/10' : disabled ? '' : 'border-border bg-control hover:bg-control-hover'}`}
            >
              <span className="flex items-center gap-2 text-sm text-heading font-medium">
                <input type="radio" name="kind" value={kind} checked={value === kind} disabled={disabled} onChange={() => onChange(kind)} className="accent-primary" />
                {t(`site.pages.add.kind.${kind}`)}
              </span>
              <span className="text-xs text-muted pl-6">{t(`site.pages.add.kind.${kind}.hint`)}</span>
              {kind === 'item' && itemNote && <span className="text-xs text-subtle pl-6">{itemNote}</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** The engine's page templates as radio cards (name and description). */
/** The value of a saved page template in the form (`part:<id>`): the built-in templates have plain ids. */
const SAVED_PREFIX = 'part:';

function TemplatePicker({ value, onChange, saved }: { value: string; onChange: (id: string) => void; saved: Array<{ id: string; name: string }> }) {
  const { t, tOr } = useI18n();
  return (
    <fieldset className="space-y-1">
      <legend className="text-xs text-muted mb-1">{t('site.pages.add.template')}</legend>
      <div role="radiogroup" aria-label={t('site.pages.add.template')} className="grid gap-2 sm:grid-cols-2">
        {templates.map((tpl: PageTemplate) => (
          <label
            key={tpl.id}
            className={`flex flex-col gap-0.5 p-2.5 rounded-lg border cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-primary ${value === tpl.id ? 'border-primary bg-primary/10' : 'border-border bg-control hover:bg-control-hover'}`}
          >
            <span className="flex items-center gap-2 text-sm text-heading font-medium">
              <input type="radio" name="template" value={tpl.id} checked={value === tpl.id} onChange={() => onChange(tpl.id)} className="accent-primary" />
              {tOr(`site.pages.template.${tpl.id}`, tpl.name)}
            </span>
            <span className="text-xs text-muted pl-6">{tpl.description}</span>
          </label>
        ))}
        {saved.map(part => (
          <label
            key={part.id}
            data-saved-template
            className={`flex flex-col gap-0.5 p-2.5 rounded-lg border cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-primary ${value === SAVED_PREFIX + part.id ? 'border-primary bg-primary/10' : 'border-border bg-control hover:bg-control-hover'}`}
          >
            <span className="flex items-center gap-2 text-sm text-heading font-medium">
              <input type="radio" name="template" value={SAVED_PREFIX + part.id} checked={value === SAVED_PREFIX + part.id} onChange={() => onChange(SAVED_PREFIX + part.id)} className="accent-primary" />
              <span className="min-w-0 truncate">{part.name}</span>
            </span>
            <span className="text-xs text-muted pl-6">{t('site.pages.add.savedTemplate')}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type RenameForm = {
  title: string;
  slug: string;
};

function RenameDialog({ page, home, onClose, onDone, onConflict }: { page: PageSummary; home: boolean; onClose: () => void; onDone: () => void; onConflict: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const form = useForm<RenameForm>({
    initial: { title: page.title, slug: page.slug },
    rules: {
      title: [required(), maxLength(200)],
      slug: home ? [] : [required(), custom<string, RenameForm>(value => slugProblem(t, value.trim(), !page.parentId))],
    },
  });
  const labels = { title: t('site.pages.rename.pageTitle'), slug: t('site.pages.rename.slug') };

  const save = async (values: RenameForm) => {
    try {
      const full = await getPage(api, page.id);
      await updatePage(api, page.id, { title: values.title.trim(), ...(home ? {} : { slug: values.slug.trim() }), revision: full.revision });
      onDone();
    } catch (err) {
      if (isCode(err, 'conflict', 409)) return onConflict();
      if (isCode(err, 'slug_taken', 409)) return void form.setServerError('slug', t('site.pages.error.slugTaken'));
      if (hasField(err)) throw err;
      return void form.setSubmitError(errorText(err));
    }
  };

  return (
    <FormDialog onClose={onClose} title={t('site.pages.rename.title', { title: page.title })} form={form} onSubmit={save} labels={labels} submitLabel={t('site.pages.rename.submit')} requireDirty>
      <FormField form={form} name="title" label={labels.title} required>
        {p => <input {...p} className={INPUT} autoFocus autoComplete="off" />}
      </FormField>
      {!home && (
        <FormField form={form} name="slug" label={labels.slug} required>
          {p => <input {...p} className={`${INPUT} font-mono`} autoComplete="off" spellCheck={false} />}
        </FormField>
      )}
    </FormDialog>
  );
}

type MoveForm = {
  parentId: string;
  position: string;
};

function MoveDialog({ page, pages, homeId, onClose, onDone }: { page: PageSummary; pages: PageSummary[]; homeId: string; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const choices = useMemo(() => parentChoices(pages, homeId, page), [pages, homeId, page]);
  const form = useForm<MoveForm>({
    initial: { parentId: page.parentId || ROOT, position: String(page.position + 1) },
    rules: { position: [required(), integer({ min: 1 })] },
  });
  const labels = { parentId: t('site.pages.move.parent'), position: t('site.pages.move.position') };
  const item = isItemPage(page);
  // an item page cannot go where another one already is (a parent holds one)
  const taken = (id: string) => item && !!itemPageUnder(pages, id === ROOT ? null : id, page.id);
  const option = (id: string, label: string, description: string | undefined) => ({ value: id, label, description: taken(id) ? t('site.pages.itemExists') : description, disabled: taken(id) });

  const save = async (values: MoveForm) => {
    try {
      await movePage(api, page.id, values.parentId === ROOT ? null : values.parentId, Number(values.position) - 1);
    } catch (err) {
      if (isCode(err, 'item_page_exists', 409) || isCode(err, 'invalid_parent')) return void form.setServerError('parentId', errorText(err));
      throw err;
    }
    onDone();
  };

  return (
    <FormDialog onClose={onClose} title={t('site.pages.move.title', { title: page.title })} form={form} onSubmit={save} labels={labels} submitLabel={t('site.pages.move.submit')} requireDirty>
      <SelectField
        form={form}
        name="parentId"
        label={labels.parentId}
        options={[option(ROOT, t('site.pages.add.topLevel'), undefined), ...choices.map(c => option(c.page.id, `${'– '.repeat(c.level - 1)}${c.page.title}`, c.page.path))]}
        hint={item ? t('site.pages.move.itemHint') : choices.length === 0 ? t('site.pages.move.noParents') : undefined}
      />
      <FormField form={form} name="position" label={labels.position} hint={t('site.pages.move.positionHint')}>
        {p => <input {...p} className={INPUT} inputMode="numeric" autoComplete="off" />}
      </FormField>
    </FormDialog>
  );
}
