import { useState } from 'react';
import {
  Badge, DataTable, EmptyState, ErrorState, Modal, Pagination, SearchBox, SkeletonTable, Tabs, tabId,
  useApi, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging,
} from '@qodalis/console-kit';
import {
  createPart, deletePart, duplicatePart, errorBody, getPartUsage, getParts, isCode, isChromeKind, updatePart, updateSite,
  type PartKind, type PartSummary, type PartUsage,
} from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { invalidateSiteData } from './pickers/data';
import { isSiteDefault, partDenied, siteFieldOf, usageTotal } from './partsView';
import { DESIGN_KINDS, designKind, navPatch } from './siteNav';
import PartNameDialog from './PartNameDialog';
import PartUsageList from './PartUsageList';
import { partEditorUrl } from './siteView';
import { relativeTime } from './timeView';
import type { TabProps } from './SitePanel';
import { ACTIONS_COL, BUTTON, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from './ui';

/** The part kinds' pickers' caches (the Header and Footer choices of pages and of the site). */
const invalidateParts = (siteId: string, kind: PartKind) => {
  if (kind === 'header') invalidateSiteData(siteId, 'headerParts');
  if (kind === 'footer') invalidateSiteData(siteId, 'footerParts');
  if (kind === 'snippet') invalidateSiteData(siteId, 'snippetParts');
  if (kind === 'shared') invalidateSiteData(siteId, 'sharedParts');
  if (kind === 'template') invalidateSiteData(siteId, 'templateParts');
};

/**
 * The Design sections (`?tab=design&view=<kind>`): Header & footer (two lists), Reusable blocks (shared and saved) and Page templates,
 * one paginated list per kind (`page`, `size`, `q` in the URL). A part opens in the part editor (`partEditorUrl`).
 */
export default function DesignTab(props: TabProps & { area: keyof typeof DESIGN_KINDS }) {
  const { t } = useI18n();
  const { go, params, area } = props;
  const kinds = DESIGN_KINDS[area] as readonly PartKind[];
  const view = designKind(area, params.get('view')) as PartKind;
  return (
    <div className="space-y-4">
      {kinds.length > 1 && (
        <Tabs
          tabs={kinds.map(kind => ({ id: kind, label: t(`site.design.view.${kind}`) }))}
          active={view}
          onChange={id => go({ ...navPatch(area), view: id, q: undefined })}
          label={t('site.design.views')}
          idPrefix="design"
        />
      )}
      <div role={kinds.length > 1 ? 'tabpanel' : undefined} aria-labelledby={kinds.length > 1 ? tabId('design', view) : undefined}>
        <PartList key={view} {...props} kind={view} />
      </div>
    </div>
  );
}

const noClick = { stopPropagation() {}, preventDefault() {} } as unknown as React.MouseEvent<HTMLButtonElement>;

type Dialog =
  | { type: 'new' }
  | { type: 'rename'; part: PartSummary }
  | { type: 'usage'; part: PartSummary; usage: PartUsage }
  | { type: 'inUse'; part: PartSummary; usage: PartUsage };

function PartList({ site, can, go, params, reloadSite, kind }: TabProps & { kind: PartKind }) {
  const { t, formatDate, locale } = useI18n();
  const ago = (iso: string) => relativeTime(iso, Date.now(), locale, t('site.time.justNow')) ?? formatDate(iso);
  const errorText = useErrorText();
  const api = useApi();
  const { notify, navigate } = useConsole();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const q = params.get('q') ?? '';
  const paging = useQueryPaging();
  const list = useAsync(() => getParts(api, site.id, { kind, q, page: paging.page + 1, size: paging.pageSize }), [api, site.id, kind, q, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const denied = partDenied(can, kind);
  const reason = denied === 'design' ? t('site.design.needsDesign') : denied === 'edit' ? t('site.design.needsEdit') : undefined;
  const field = siteFieldOf(kind);
  const open = (part: PartSummary) => navigate(partEditorUrl(site.id, part.id));
  const changed = () => {
    invalidateParts(site.id, kind);
    void list.refresh();
  };

  const duplicate = async (part: PartSummary) => {
    setBusy(`dup:${part.id}`);
    try {
      const copy = await duplicatePart(api, part.id);
      notify(t('site.design.duplicated', { name: copy.name }), 'success');
      changed();
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const showUsage = async (part: PartSummary) => {
    setBusy(`usage:${part.id}`);
    try {
      setDialog({ type: 'usage', part, usage: await getPartUsage(api, part.id) });
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = (part: PartSummary) =>
    void confirm({
      title: t('site.design.deleteTitle', { name: part.name }),
      message: t('site.design.deleteMessage'),
      confirmLabel: t('site.design.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deletePart(api, part.id);
        } catch (err) {
          const body = errorBody(err);
          if (isCode(err, 'in_use', 409) && body?.usage) {
            setDialog({ type: 'inUse', part, usage: { parts: [], ...body.usage } });
            return;
          }
          notify(errorText(err), 'error');
          throw err;
        }
        notify(t('site.design.deleted', { name: part.name }), 'success');
        changed();
      },
    });

  /** The site's default header or footer (`site:design`): this part, or `null` for the built-in one. */
  const setDefault = async (part: PartSummary | null) => {
    if (!field) return;
    setBusy(`default:${part?.id ?? field}`);
    try {
      await updateSite(api, site.id, { [field]: part?.id ?? null, revision: site.revision });
      invalidateParts(site.id, kind);
      notify(t(part ? `site.design.defaultSet.${field}` : `site.design.defaultReset.${field}`, { name: part?.name ?? '' }), 'success');
      reloadSite();
    } catch (err) {
      notify(errorText(err), 'error');
      if (isCode(err, 'conflict', 409)) reloadSite();
    } finally {
      setBusy(null);
    }
  };

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={4} label={t('site.design.loading')} />;
  if (!list.data) return <ErrorState title={t('site.design.loadFailed')} error={list.error} onRetry={list.refetch} />;

  const newButton = (
    <button type="button" className={PRIMARY_BUTTON} disabled={denied !== null} title={reason} onClick={() => setDialog({ type: 'new' })}>{t(`site.design.new.${kind}`)}</button>
  );
  const actionsOf = (part: PartSummary) => {
    const isDefault = isSiteDefault(site, part);
    const write = can.edit;
    const name = part.name;
    return [
      { key: 'open', label: t('site.design.open'), ariaLabel: `${t('site.design.open')} ${name}`, onClick: () => open(part) },
      ...(write ? [
        { key: 'rename', label: t('site.design.rename'), ariaLabel: `${t('site.design.rename')} ${name}`, disabled: denied !== null, title: reason, onClick: () => setDialog({ type: 'rename', part }) },
        { key: 'duplicate', label: t('site.design.duplicate'), ariaLabel: `${t('site.design.duplicate')} ${name}`, disabled: denied !== null || busy !== null, title: reason, onClick: () => void duplicate(part) },
      ] : []),
      { key: 'usage', label: t('site.design.usage'), ariaLabel: `${t('site.design.usage')} ${name}`, disabled: busy !== null, onClick: () => void showUsage(part) },
      ...(field && write ? [isDefault
        ? { key: 'builtin', label: t(`site.design.useBuiltin.${field}`), ariaLabel: `${t(`site.design.useBuiltin.${field}`)} (${name})`, disabled: !can.design || busy !== null, title: can.design ? undefined : t('site.design.needsDesign'), onClick: () => void setDefault(null) }
        : { key: 'default', label: t(`site.design.useAsDefault.${field}`), ariaLabel: `${t(`site.design.useAsDefault.${field}`)} (${name})`, disabled: !can.design || busy !== null, title: can.design ? undefined : t('site.design.needsDesign'), onClick: () => void setDefault(part) }] : []),
      ...(write ? [{ key: 'delete', label: t('site.design.delete'), ariaLabel: `${t('site.design.delete')} ${name}`, tone: 'danger' as const, disabled: denied !== null || busy !== null, title: reason, onClick: () => remove(part) }] : []),
    ];
  };

  return (
    <div className="space-y-3">
      <Toolbar>
        {can.edit && newButton}
        <SearchBox value={q} onApply={v => go({ q: v || undefined })} label={t('site.design.search')} />
        {q && <button type="button" className={BUTTON} onClick={() => go({ q: undefined })}>{t('site.design.clearSearch')}</button>}
      </Toolbar>
      <p className="text-xs text-muted">{t(`site.design.hint.${kind}`)}</p>
      {isChromeKind(kind) && !site[kind] && <p className="text-xs text-subtle">{t(`site.design.builtinInUse.${kind}`)}</p>}
      <DataTable
        data={list.data.items}
        keyExtractor={p => p.id}
        emptyMessage={
          q ? (
            <EmptyState message={t('site.design.noMatch')} detail={t('site.design.noMatchHint')} />
          ) : (
            <EmptyState message={t(`site.design.empty.${kind}`)} detail={can.edit ? t(`site.design.emptyHint.${kind}`) : undefined} action={can.edit ? newButton : undefined} />
          )
        }
        columns={[
          {
            key: 'name',
            header: t('site.design.name'),
            render: p => (
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <button type="button" className="font-medium text-heading hover:underline text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded" onClick={() => open(p)}>
                    <Trunc text={p.name} max="max-w-[16rem] xl:max-w-[26rem]" />
                  </button>
                  {isSiteDefault(site, p) && <Badge variant="success">{t('site.design.default')}</Badge>}
                </div>
                <MobileMeta>
                  <time dateTime={p.updatedAt} title={formatDate(p.updatedAt)}>{ago(p.updatedAt)}</time>
                </MobileMeta>
              </div>
            ),
          },
          { key: 'updated', header: t('site.design.updated'), className: 'hidden md:table-cell', render: p => <time dateTime={p.updatedAt} title={formatDate(p.updatedAt)} className="text-xs text-muted whitespace-nowrap">{ago(p.updatedAt)}</time> },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: p => {
              // "Open" is the row's button; the other actions are in the "…" menu, the danger one last
              const [primary, ...rest] = actionsOf(p);
              const more = rest.map(a => ({ key: a.key, label: a.label, tone: a.tone === 'danger' ? ('danger' as const) : ('default' as const), disabled: a.disabled, title: a.title, onSelect: () => (a.onClick as (e?: unknown) => void)(noClick) }));
              return <RowActions label={t('site.design.actionsFor', { name: p.name })} items={[primary]} overflow={more} />;
            },
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />

      {dialog?.type === 'new' && (
        <PartNameDialog
          title={t(`site.design.new.${kind}`)}
          submitLabel={t('site.design.create')}
          initial=""
          onClose={() => setDialog(null)}
          onSubmit={async name => {
            const created = await createPart(api, site.id, { kind, name, document: { version: 1, blocks: [] } });
            invalidateParts(site.id, kind);
            setDialog(null);
            navigate(partEditorUrl(site.id, created.id));
          }}
        />
      )}
      {dialog?.type === 'rename' && (
        <PartNameDialog
          title={t('site.design.renameTitle', { name: dialog.part.name })}
          submitLabel={t('site.design.renameSubmit')}
          initial={dialog.part.name}
          requireDirty
          onClose={() => setDialog(null)}
          onConflict={changed}
          onSubmit={async name => {
            await updatePart(api, dialog.part.id, { name, revision: dialog.part.revision });
            notify(t('site.design.renamed', { name }), 'success');
            setDialog(null);
            changed();
            // the site's default may be this part: the header of the page shows its name
            if (isSiteDefault(site, dialog.part)) reloadSite();
          }}
        />
      )}
      <Modal
        open={dialog?.type === 'usage' || dialog?.type === 'inUse'}
        onClose={() => setDialog(null)}
        title={dialog?.type === 'inUse' ? t('site.design.inUseTitle', { name: dialog.part.name }) : dialog?.type === 'usage' ? t('site.design.usageTitle', { name: dialog.part.name }) : ''}
        actions={<button type="button" className={BUTTON} onClick={() => setDialog(null)}>{t('site.design.close')}</button>}
      >
        {(dialog?.type === 'usage' || dialog?.type === 'inUse') && (
          <div className="space-y-2">
            {dialog.type === 'inUse' && <p className="text-sm">{t('site.design.inUseMessage')}</p>}
            {usageTotal(dialog.usage) === 0 ? (
              <p className="text-sm text-muted">{t('site.design.usage.none')}</p>
            ) : (
              <PartUsageList usage={dialog.usage} siteId={site.id} onNavigate={() => setDialog(null)} />
            )}
          </div>
        )}
      </Modal>
      {confirmDialog}
    </div>
  );
}
