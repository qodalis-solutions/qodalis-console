import { useId, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { EmptyState, ErrorState, Pagination, SearchBox, SkeletonTable } from '@qodalis/console-kit';
import Badge from '../../components/Badge';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import MonoPanel from '../../components/MonoPanel';
import { useConfirm } from '../../components/useConfirm';
import { deleteCustomType, getEventCatalog, getEventSubscribers, getEventTransport, isMissing, listCustomTypes, subscriberPath, typePath, type CustomEventType, type EventCatalogItem } from '../../api/events';
import { matchesPattern } from '../../context/WebSocketContext';
import { useExtensions } from '../../context/ExtensionsContext';
import { useApi } from '../../hooks/useApi';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import { useI18n } from '../../i18n';
import SourceName from './SourceName';
import { shortSource } from './sourceNames';
import { audienceText } from './eventModel';
import CustomTypeDialog from './CustomTypeDialog';
import PublishDialog from './PublishDialog';
import { chipOf, consolePath, titleOf } from './map/subscriberText';

const json = (value: unknown) => JSON.stringify(value, null, 2) ?? '';
const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors';

/** The fields of a type's schema as a list: name, type, whether required, description. */
export function Fields({ schema }: { schema: NonNullable<EventCatalogItem['schema']> }) {
  const { t } = useI18n();
  const heading = useId();
  const props = Object.entries(schema.properties ?? {});
  if (props.length === 0) return null;
  // The region is named by its heading, so "Fields of the data" is there once (a label of its own would say it twice)
  return (
    <section aria-labelledby={heading} className="space-y-1">
      <h4 id={heading} className="text-xs font-semibold text-heading">{t('eventsAdmin.fields')}</h4>
      <ul className="space-y-0.5 text-xs">
        {props.map(([name, p]) => (
          <li key={name}><span className="font-mono text-heading">{name}</span> <span className="text-subtle">{p.type ?? ''}{schema.required?.includes(name) ? ' *' : ''}</span>{(p.description ?? p.title) && <span className="text-muted"> — {p.description ?? p.title}</span>}</li>
        ))}
      </ul>
    </section>
  );
}

/** One type: who may see it in words, badges, fields, sample, who reacts to it; Publish a test event, and edit or delete for a custom type. */
function Details({ item, onClose, onPublish, onEdit, onDelete, canPublish, canAdmin }: {
  item: EventCatalogItem; onClose: () => void; onPublish: () => void; onEdit: () => void; onDelete: () => void; canPublish: boolean; canAdmin: boolean;
}) {
  const { t } = useI18n();
  // Who reacts: the subscribers that match the type (`events:admin`); a server without the route, or a person without the permission, gets the delivery groups
  const reaction = useApi(async () => {
    if (canAdmin) {
      try {
        const answer = await getEventSubscribers({ type: item.type, size: 500 });
        return { subscribers: answer.items, incomplete: answer.incomplete === true, groups: null };
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    }
    const transport = await getEventTransport().catch(() => null);
    return { subscribers: null, incomplete: false, groups: (transport?.groups ?? []).filter(g => matchesPattern(g.pattern, item.type)) };
  }, [item.type, canAdmin]);
  const audience = audienceText(item.audience, t);
  return (
    <Modal
      open
      onClose={onClose}
      title={<span className="font-mono text-sm break-all">{item.type}</span>}
      size="lg"
      actions={
        <>
          <Link to={typePath(item.type, 'catalog')} className={BUTTON}>{t('eventsStats.openTypePage')}</Link>
          {canPublish && item.publishable && <button type="button" className={BUTTON} onClick={onPublish}>{t('eventsAdmin.publishTest')}</button>}
          {canAdmin && item.custom && <button type="button" className={BUTTON} onClick={onEdit}>{t('eventsAdmin.edit')}</button>}
          {canAdmin && item.custom && <button type="button" className={`${BUTTON} text-error`} onClick={onDelete}>{t('eventsAdmin.deleteType')}</button>}
          <button type="button" className={BUTTON} onClick={onClose}>{t('eventsAdmin.close')}</button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {item.description && <p className="text-text">{item.description}</p>}
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
          {audience && <div><dt className="text-subtle">{t('eventsAdmin.whoMaySee')}</dt><dd className="text-text">{audience}</dd></div>}
          {item.group && <div><dt className="text-subtle">{t('eventsAdmin.colGroup')}</dt><dd className="text-text">{item.group}</dd></div>}
          {item.source && <div><dt className="text-subtle">{t('eventsAdmin.colSource')}</dt><dd className="font-mono text-text"><SourceName name={item.source} /></dd></div>}
        </dl>
        <div className="flex flex-wrap gap-1.5">
          {item.local && <Badge variant="neutral">{t('eventsAdmin.local')}</Badge>}
          {item.publishable && <Badge variant="info">{t('eventsAdmin.publishable')}</Badge>}
          {item.triggers === false && <Badge variant="warning">{t('eventsAdmin.noTrigger')}</Badge>}
          {item.history === false && <Badge variant="neutral">{t('eventsAdmin.noHistory')}</Badge>}
          {item.custom && <Badge variant="success">{t('eventsAdmin.custom')}</Badge>}
        </div>
        {/* The server leaves fields and sample out for a caller who is not in the type's audience */}
        {!item.schema && item.sample === undefined && item.audience !== undefined && item.audience !== 'internal' && <p className="text-xs text-muted">{t('eventsAdmin.fieldsHidden')}</p>}
        {item.schema && <Fields schema={item.schema} />}
        {item.sample !== undefined && <MonoPanel title={t('eventsAdmin.sample')} lines={json(item.sample).split('\n')} className="max-h-48" />}
        <section aria-label={t('eventsAdmin.reacts')} className="space-y-1">
          <h4 className="text-xs font-semibold text-heading">{t('eventsAdmin.reacts')}</h4>
          {reaction.loading && !reaction.data ? null : !reaction.data ? (
            <p className="text-xs text-error">{t('eventsAdmin.reactsFailed')}</p>
          ) : reaction.data.subscribers ? (
            <>
              {reaction.data.subscribers.length === 0 ? (
                <p className="text-xs text-muted">{t('eventsAdmin.reactsNoneSub')}</p>
              ) : (
                <ul className="text-xs space-y-1">
                  {reaction.data.subscribers.map((s, i) => {
                    const href = consolePath(s.link);
                    return (
                    <li key={i} className="flex flex-wrap items-baseline gap-x-2">
                      {s.system && <Badge variant="info">{t('eventsAdmin.mapSystem')}</Badge>}
                      <Badge variant="neutral">{chipOf(s, t)}</Badge>
                      {href ? <Link to={href} className="text-accent underline">{titleOf(s)}</Link> : <span className="text-heading">{titleOf(s)}</span>}
                      {s.key && <Link to={subscriberPath(s.key, 'catalog')} className="text-accent underline">{t('eventsStats.details')}</Link>}
                      {s.pattern !== item.type && <span className="font-mono text-muted">{s.pattern}</span>}
                      <SourceName name={s.source} paren className="text-muted" />
                    </li>
                    );
                  })}
                </ul>
              )}
              {reaction.data.incomplete && <p className="text-xs text-warning">{t('eventsAdmin.mapIncomplete')}</p>}
            </>
          ) : reaction.data.groups!.length === 0 ? (
            <p className="text-xs text-muted">{t('eventsAdmin.reactsNone')}</p>
          ) : (
            <ul className="text-xs space-y-0.5">{reaction.data.groups!.map(g => <li key={g.group}><span className="font-mono text-heading">{g.group}</span> <span className="text-muted">({g.source})</span></li>)}</ul>
          )}
        </section>
      </div>
    </Modal>
  );
}

/**
 * The event catalog: paged, searchable, grouped by plugin on each page; a row opens the type. With `events:publish` a
 * publishable type can be tried; with `events:admin` custom types are created, edited and deleted (after a confirmation).
 */
export default function CatalogTab() {
  const { t, formatDate } = useI18n();
  const { hasPermission } = useExtensions();
  const canPublish = hasPermission('events:publish');
  const canAdmin = hasPermission('events:admin');
  const { confirm, dialog } = useConfirm();
  const [params, setParams] = useSearchParams();
  const paging = useSearchPaging({ prefix: 'catalog' });
  const q = params.get('cq') ?? '';
  const source = params.get('csource') ?? '';
  const [open, setOpen] = useState<EventCatalogItem | null>(null);
  const [publishing, setPublishing] = useState<EventCatalogItem | null>(null);
  // `true`: a new custom type; a type: its edit
  const [editing, setEditing] = useState<true | CustomEventType | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const set = (patch: Record<string, string>) => setParams(prev => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete('catalogpage');
    return next;
  }, { replace: true });
  const list = useApi(() => getEventCatalog({ page: paging.page + 1, size: paging.pageSize, q, source: source || undefined }), [paging.page, paging.pageSize, q, source]);
  useClampSearchPage(paging, list.data?.total);
  // A link from the Map (`?ctype=<type>`) opens that type once the page has it; closing it drops the parameter
  const wanted = params.get('ctype');
  const current = open ?? (wanted ? list.data?.items.find(e => e.type === wanted) ?? null : null);
  const closeDetails = () => {
    setOpen(null);
    if (wanted) setParams(prev => { const next = new URLSearchParams(prev); next.delete('ctype'); return next; }, { replace: true });
  };

  // A server from before audiences and custom types sends neither: no column, no "New event type"
  const knowsAudiences = (list.data?.items ?? []).some(e => e.audience !== undefined);
  const groups = useMemo(() => {
    const by = new Map<string, EventCatalogItem[]>();
    for (const item of list.data?.items ?? []) by.set(item.source ?? '', [...(by.get(item.source ?? '') ?? []), item]);
    return [...by.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [list.data]);

  const edit = async (item: EventCatalogItem) => {
    try {
      const stored = (await listCustomTypes()).find(c => c.type === item.type);
      closeDetails();
      setEditing(stored ?? { type: item.type, description: item.description ?? '', audience: 'internal' });
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };
  const remove = async (item: EventCatalogItem) => {
    if (!(await confirm({ title: t('eventsAdmin.deleteTypeTitle'), message: t('eventsAdmin.deleteTypeMessage', { type: item.type }), confirmLabel: t('eventsAdmin.deleteType'), cancelLabel: t('eventsAdmin.cancel'), tone: 'danger' }))) return;
    try {
      await deleteCustomType(item.type);
      closeDetails();
      setNote(t('eventsAdmin.typeDeleted'));
      list.refresh();
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={q} onApply={v => set({ cq: v })} label={t('eventsAdmin.catalogSearch')} />
        {source && <button type="button" className={BUTTON} onClick={() => set({ csource: '' })}>{t('eventsAdmin.colSource')}: {shortSource(source)} ×</button>}
        {canAdmin && knowsAudiences && <button type="button" className={`${BUTTON} ml-auto`} onClick={() => setEditing(true)}>{t('eventsAdmin.newType')}</button>}
      </div>
      {note && <div role="status" className="rounded-lg border border-info/30 bg-info/[0.06] px-3 py-2 text-xs text-info">{note}</div>}
      {list.loading && !list.data ? (
        <SkeletonTable rows={6} columns={4} />
      ) : !list.data ? (
        <ErrorState title={t('eventsAdmin.catalogFailed')} error={list.error} onRetry={list.refetch} />
      ) : list.data.items.length === 0 ? (
        <EmptyState message={q || source ? t('eventsAdmin.catalogNoMatch') : t('eventsAdmin.catalogEmpty')} />
      ) : (
        <>
          {groups.map(([name, items]) => (
            <section key={name} aria-label={shortSource(name) || '—'} className="space-y-1">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-subtle"><button type="button" onClick={() => set({ csource: name })} className="hover:underline" title={shortSource(name) !== name ? name : undefined}>{shortSource(name) || '—'}</button></h3>
              <DataTable
                data={items}
                keyExtractor={e => e.type}
                onRowClick={setOpen}
                columns={[
                  {
                    key: 'type',
                    header: t('eventsAdmin.colType'),
                    render: (e: EventCatalogItem) => (
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={ev => { ev.stopPropagation(); setOpen(e); }} className="font-mono text-xs text-heading hover:underline">{e.type}</button>
                        {e.local && <Badge variant="neutral">{t('eventsAdmin.local')}</Badge>}
                        {e.custom && <Badge variant="success">{t('eventsAdmin.custom')}</Badge>}
                        {e.triggers === false && <Badge variant="warning">{t('eventsAdmin.noTrigger')}</Badge>}
                        {e.history === false && <Badge variant="neutral">{t('eventsAdmin.noHistory')}</Badge>}
                      </div>
                    ),
                  },
                  { key: 'description', header: t('eventsAdmin.colDescription'), className: 'hidden sm:table-cell', render: (e: EventCatalogItem) => <span className="text-xs text-muted">{e.description ?? ''}</span> },
                  { key: 'page', header: '', className: 'w-px whitespace-nowrap', render: (e: EventCatalogItem) => <Link to={typePath(e.type, 'catalog')} onClick={ev => ev.stopPropagation()} aria-label={t('eventsStats.openTypeOf', { type: e.type })} className="text-xs text-accent hover:underline">{t('eventsStats.details')}</Link> },
                  ...(knowsAudiences ? [{ key: 'audience', header: t('eventsAdmin.whoMaySee'), className: 'hidden md:table-cell', render: (e: EventCatalogItem) => <span className="text-xs text-muted">{audienceText(e.audience, t) ?? ''}</span> }] : []),
                ]}
              />
            </section>
          ))}
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {current && (
        <Details
          item={current}
          canPublish={canPublish}
          canAdmin={canAdmin}
          onClose={closeDetails}
          onPublish={() => { setPublishing(current); closeDetails(); }}
          onEdit={() => void edit(current)}
          onDelete={() => void remove(current)}
        />
      )}
      {publishing && <PublishDialog item={publishing} onClose={() => setPublishing(null)} onPublished={info => { setPublishing(null); setNote(info?.scheduledFor ? t('eventsQueues.scheduledAs', { when: formatDate(info.scheduledFor, { dateStyle: 'medium', timeStyle: 'medium' }) }) : t('eventsAdmin.publishDone')); }} />}
      {editing && <CustomTypeDialog existing={editing === true ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setNote(t('eventsAdmin.typeSaved')); list.refresh(); }} />}
      {dialog}
    </div>
  );
}
