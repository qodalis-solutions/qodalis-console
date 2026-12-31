import { useEffect, useMemo, useState } from 'react';
import { Badge, EmptyState, ErrorState, Modal, Pagination, SkeletonTable, SkeletonText, Switch, useApi, useAsync, useClampPage, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { invalidateSiteData } from './pickers/data';
import { errorBody, isCode, getAllDataCollections, getDataCollections, getSampleRows, updateSite, type DataCollection, type SampleRows, type Site } from './api';
import { isFormCollection, notOffered, PREVIEW_ROWS, toggled } from './dataView';
import { useI18n } from './i18n';
import { useErrorText } from './errors';
import RowsTable from './RowsTable';
import type { Abilities } from './siteView';
import { BUTTON, CARD } from './ui';
import { SectionHeader } from './layout';

/** The collections the server offers and which of them the site may use (switches need `site:admin`; a form of the site itself is always on). */
export default function CollectionsView({ site, can, reloadSite, version = 0 }: { site: Site; can: Abilities; reloadSite: () => void; version?: number }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const paging = useQueryPaging({ prefix: 'col' });
  const list = useAsync(() => getDataCollections(api, site.id, { page: paging.page + 1, size: paging.pageSize }), [api, site.id, paging.page, paging.pageSize, version]);
  useClampPage(paging, list.data?.total);
  // Every collection id the server offers, to find the allowed ones that nothing offers any more
  const everything = useAsync(() => getAllDataCollections(api, site.id), [api, site.id, version]);
  // The allowed list and the site revision as last known: they follow the site whenever it is read again (another admin or a command may have changed the list), and a save sends the revision it is based on
  const [allowed, setAllowed] = useState<string[]>(site.dataCollections);
  const [revision, setRevision] = useState(site.revision);
  useEffect(() => {
    setAllowed(site.dataCollections);
    setRevision(site.revision);
  }, [site.dataCollections, site.revision]);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [preview, setPreview] = useState<DataCollection | { id: string; label: string } | null>(null);

  const orphans = useMemo(() => (everything.data ? notOffered(allowed, new Set(everything.data.map(c => c.id))) : []), [allowed, everything.data]);

  const change = async (id: string, on: boolean) => {
    setSaving(true);
    try {
      const updated = await updateSite(api, site.id, { dataCollections: toggled(allowed, id, on), revision });
      invalidateSiteData(site.id, 'collections');
      setAllowed(updated.dataCollections);
      setRevision(updated.revision);
      notify(t('site.data.saved'), 'success');
      reloadSite();
    } catch (err) {
      // The list changed under this screen: nothing was saved; the site is read again so the switches show what is allowed now
      if (isCode(err, 'conflict', 409)) {
        reloadSite();
        invalidateSiteData(site.id, 'collections');
        notify(t('site.data.conflict'), 'error');
      } else notify(`${t('site.data.saveFailed')}: ${errorText(err)}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  let body;
  if (list.loading && !list.data) body = <SkeletonTable rows={3} columns={3} label={t('site.data.collectionsLoading')} />;
  else if (!list.data) body = <ErrorState title={t('site.data.collectionsFailed')} error={list.error} onRetry={list.refetch} />;
  else {
    body = (
      <>
        {orphans.length > 0 && (
          <div role="group" aria-label={t('site.data.orphanTitle')} className={`${CARD} p-4 space-y-2`}>
            <p className="text-sm font-medium text-heading">{t('site.data.orphanTitle')}</p>
            <p className="text-xs text-muted">{t('site.data.orphanHint')}</p>
            <ul className="space-y-1">
              {orphans.map(id => (
                <li key={id} className="flex flex-wrap items-center gap-2">
                  <Switch checked aria-label={t('site.data.orphanSwitch', { name: id })} disabled={!can.admin || saving} onChange={on => void change(id, on)} />
                  <span className="text-sm font-mono text-heading">{id}</span>
                  <span className="text-xs text-muted">{t('site.data.orphanText')}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {list.data.items.length === 0 && orphans.length === 0 ? (
          <EmptyState message={t('site.data.collectionsEmpty')} detail={t('site.data.collectionsEmptyHint')} />
        ) : (
          <ul className="space-y-3" aria-label={t('site.data.collections')}>
            {list.data.items.map(c => {
              const form = isFormCollection(c.id);
              const on = form || allowed.includes(c.id);
              const open = expanded === c.id;
              return (
                <li key={c.id} className={`${CARD} p-4 space-y-2`} aria-label={c.label}>
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2">
                    <Switch
                      checked={on}
                      aria-label={t('site.data.allowSwitch', { name: c.label })}
                      disabled={form || !can.admin || saving}
                      onChange={next => void change(c.id, next)}
                    />
                    <span className="min-w-0 flex-1 basis-48">
                      <span className="flex items-baseline gap-x-2">
                        <span className="text-sm font-medium text-heading truncate">{c.label}</span>
                        <span className="text-xs font-mono text-muted truncate" title={c.id}>{c.id}</span>
                      </span>
                      {form && <span className="block text-xs text-muted">{t('site.data.formAlways')}</span>}
                    </span>
                    <Badge variant="neutral">{t('site.data.fieldCount', { count: c.fields.length })}</Badge>
                    <Badge variant={c.keyField ? 'info' : 'neutral'}>{c.keyField ? t('site.data.keyBadge', { field: c.keyField }) : t('site.data.noKey')}</Badge>
                    <span className="ml-auto flex shrink-0 gap-2">
                      <button type="button" className={BUTTON} aria-expanded={open} aria-label={`${open ? t('site.data.hideFields') : t('site.data.showFields')} ${c.label}`} onClick={() => setExpanded(open ? null : c.id)}>
                        {open ? t('site.data.hideFields') : t('site.data.showFields')}
                      </button>
                      <button type="button" className={BUTTON} aria-label={t('site.data.previewOf', { name: c.label })} disabled={!on} onClick={() => setPreview(c)}>{t('site.data.preview')}</button>
                    </span>
                  </div>
                  {open && (
                    <ul aria-label={t('site.data.fieldsOf', { name: c.label })} className="divide-y divide-border text-xs border border-border rounded-lg">
                      {c.fields.map(f => (
                        <li key={f.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1.5">
                          <span className="font-mono text-heading">{f.name}</span>
                          <span className="text-muted">{f.label}</span>
                          <Badge variant="neutral">{t(`site.data.type.${f.type}`)}</Badge>
                          {f.name === c.keyField && <Badge variant="info">{t('site.data.keyMarker')}</Badge>}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      </>
    );
  }

  return (
    <section aria-label={t('site.data.collections')} className="space-y-4">
      <SectionHeader title={t('site.data.collections')} description={t('site.data.collectionsHint')} extra={!can.admin && <p role="note" className="text-xs text-muted">{t('site.data.readOnlyNote')}</p>} />
      {body}
      {preview && <PreviewDialog siteId={site.id} collection={preview} onClose={() => setPreview(null)} />}
    </section>
  );
}

/** The first rows of an allowed collection, as a site sees them. */
function PreviewDialog({ siteId, collection, onClose }: { siteId: string; collection: { id: string; label: string }; onClose: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  // A refusal comes back as a value, so its code is known (useAsync keeps only the message of an error)
  const result = useAsync(async (): Promise<{ rows: SampleRows } | { problem: 'unavailable' | 'notAllowed' | 'failed' }> => {
    try {
      return { rows: await getSampleRows(api, siteId, collection.id, PREVIEW_ROWS) };
    } catch (err) {
      const code = errorBody(err)?.code;
      if (code === 'source_unavailable') return { problem: 'unavailable' };
      if (code === 'collection_not_allowed') return { problem: 'notAllowed' };
      return { problem: 'failed' };
    }
  }, [api, siteId, collection.id]);
  const data = result.data;
  return (
    <Modal open onClose={onClose} title={t('site.data.previewTitle', { name: collection.label })} size="lg" actions={<button type="button" className={BUTTON} onClick={onClose}>{t('site.data.close')}</button>}>
      <div className="space-y-2">
        {!data ? (
          <SkeletonText lines={3} label={t('site.data.previewLoading')} />
        ) : 'problem' in data ? (
          <div role="alert" className="space-y-2">
            <p className="text-sm text-text">{t(data.problem === 'unavailable' ? 'site.data.previewUnavailable' : data.problem === 'notAllowed' ? 'site.data.previewNotAllowed' : 'site.data.previewFailed')}</p>
            {data.problem !== 'notAllowed' && <button type="button" className={BUTTON} onClick={() => result.refetch()}>{t('site.data.retry')}</button>}
          </div>
        ) : data.rows.rows.length === 0 ? (
          <EmptyState message={t('site.data.previewEmpty')} />
        ) : (
          <>
            <p className="text-xs text-muted">{t('site.data.previewHint')}</p>
            <RowsTable label={t('site.data.previewTitle', { name: collection.label })} columns={data.rows.fields.map(f => f.name)} rows={data.rows.rows} />
          </>
        )}
      </div>
    </Modal>
  );
}
