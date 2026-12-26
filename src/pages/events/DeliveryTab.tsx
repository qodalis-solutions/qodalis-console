import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { EmptyState, ErrorState, Pagination, SkeletonTable } from '@qodalis/console-kit';
import Badge from '../../components/Badge';
import DataTable from '../../components/DataTable';
import MonoPanel from '../../components/MonoPanel';
import Modal from '../../components/Modal';
import { discardAllDead, discardDeadLetters, errorParts, getDeadLetters, replayAllDead, replayDeadLetters, subscriberPath, type DeadLetter, type EventGroupStats, type EventTransportInfo } from '../../api/events';
import type { AsyncResult } from '../../hooks/useApi';
import { useApi } from '../../hooks/useApi';
import { useExtensions } from '../../context/ExtensionsContext';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import { useI18n } from '../../i18n';
import SourceName from './SourceName';
import { runDeadBatches } from './queues/model';
import { useLiveReload } from '../../hooks/useLiveReload';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

const DANGER = 'px-3 py-1.5 text-xs rounded-lg bg-error text-on-primary hover:opacity-90 transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const PRIMARY = 'px-3 py-1.5 text-xs rounded-lg bg-primary text-on-primary hover:bg-primary-hover transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/**
 * The dead letters of one group: paged, with Replay and Discard for the selection and for all of the group, each after a confirmation.
 * Replaying and discarding need `events:operate` (without it the list is read-only); a system group needs its name typed, which the
 * Console sends as `confirm=<group>` (a server that asks for it anyway, 409 `confirm_required`, gets the typed field too). A 403 or 409
 * of the server is shown in its own words.
 */
export function DeadLetters({ group, system = false, onChanged, bulk = true }: { group: string; /** One of the server's own groups: its name is typed to confirm. */ system?: boolean; onChanged: () => void; /** `false`: Replay all and Discard all are the group's Actions (they repeat while the server says `more`). */ bulk?: boolean }) {
  const { t, formatDate } = useI18n();
  const { hasPermission } = useExtensions();
  const canOperate = hasPermission('events:operate');
  const paging = useSearchPaging({ prefix: 'dead' });
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; error?: boolean } | null>(null);
  const [asking, setAsking] = useState<{ kind: 'replay' | 'discard'; ids?: string[] } | null>(null);
  const [typed, setTyped] = useState('');
  const [askError, setAskError] = useState<string | null>(null);
  // The server asked for the name although the group was not known to be a system one
  const [forced, setForced] = useState(false);
  // Replay all / Discard all repeat while the server says `more`: the total so far, and Stop
  const [progress, setProgress] = useState<number | null>(null);
  const stopped = useRef(false);
  useEffect(() => () => { stopped.current = true; }, []);
  const list = useApi(() => getDeadLetters({ group, page: paging.page + 1, size: paging.pageSize }), [group, paging.page, paging.pageSize]);
  useClampSearchPage(paging, list.data?.total);
  const items = list.data?.items ?? [];
  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const needsName = system || forced;
  const ask = (kind: 'replay' | 'discard', ids?: string[]) => { setAsking({ kind, ids }); setTyped(''); setAskError(null); setForced(false); setProgress(null); stopped.current = false; };
  const close = () => { if (!busy) setAsking(null); };
  const run = async () => {
    if (!asking) return;
    const { kind, ids } = asking;
    setBusy(true);
    setAskError(null);
    try {
      if (ids) {
        const answer = kind === 'replay' ? await replayDeadLetters(group, ids, needsName) : await discardDeadLetters(group, ids, needsName);
        const count = kind === 'replay' ? (answer as { replayed: number }).replayed : (answer as { discarded: number }).discarded;
        setResult({ text: t(kind === 'replay' ? 'eventsAdmin.replayDone' : 'eventsAdmin.discardDone', { count }) });
      } else {
        // All of the group: the server does 500 a call, so ask again (with `before`) while it says `more`, until the person stops it
        const send = kind === 'replay' ? replayAllDead : discardAllDead;
        const { total, more } = await runDeadBatches(before => send(group, needsName, before), { stopped: () => stopped.current, onProgress: setProgress });
        setResult(more ? { text: t('eventsQueues.stoppedAfter', { count: total }) } : { text: t(kind === 'replay' ? 'eventsAdmin.replayDone' : 'eventsAdmin.discardDone', { count: total }) });
      }
      setSelected(new Set());
      setAsking(null);
    } catch (err) {
      // The refusal stays in the dialog, in the server's words; a missing confirmation asks for the name
      if (errorParts(err).code === 'confirm_required') { setForced(true); setTyped(''); }
      setAskError(errorParts(err).text);
    } finally {
      setBusy(false);
      list.refresh();
      onChanged();
    }
  };
  const what = asking ? (asking.ids ? t('eventsAdmin.whatSelected', { count: asking.ids.length }) : t('eventsAdmin.whatAll')) : '';
  const discarding = asking?.kind === 'discard';
  const looping = !!asking && !asking.ids && progress !== null;

  const ids = [...selected];
  return (
    <section aria-label={t('eventsAdmin.deadTitle', { group })} className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium text-heading mr-auto">{t('eventsAdmin.deadTitle', { group })}</h3>
        {canOperate && <button type="button" className={BUTTON} disabled={busy || ids.length === 0} onClick={() => ask('replay', ids)}>{t('eventsAdmin.replaySelected', { count: ids.length })}</button>}
        {canOperate && <button type="button" className={BUTTON} disabled={busy || ids.length === 0} onClick={() => ask('discard', ids)}>{t('eventsAdmin.discardSelected', { count: ids.length })}</button>}
        {canOperate && bulk && <button type="button" className={BUTTON} disabled={busy || !list.data?.total} onClick={() => ask('replay')}>{t('eventsAdmin.replayAll')}</button>}
        {canOperate && bulk && <button type="button" className={`${BUTTON} text-error`} disabled={busy || !list.data?.total} onClick={() => ask('discard')}>{t('eventsAdmin.discardAll')}</button>}
      </div>
      {!canOperate && <p className="text-xs text-muted">{t('eventsQueues.needOperate')}</p>}
      {result && <div role={result.error ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-xs ${result.error ? 'border-error/40 bg-error/10 text-error' : 'border-info/30 bg-info/[0.06] text-info'}`}>{result.text}</div>}
      {list.loading && !list.data ? (
        <SkeletonTable rows={3} columns={5} />
      ) : !list.data ? (
        <ErrorState title={t('eventsAdmin.deadFailed')} error={list.error} onRetry={list.refetch} />
      ) : (
        <>
          <DataTable
            data={items}
            keyExtractor={d => d.id}
            emptyMessage={<EmptyState message={t('eventsAdmin.deadEmpty')} />}
            columns={[
              ...(canOperate ? [{ key: 'select', header: '', className: 'w-px', render: (d: DeadLetter) => <input type="checkbox" aria-label={t('eventsAdmin.selectRow', { id: d.id })} checked={selected.has(d.id)} onChange={() => toggle(d.id)} /> }] : []),
              { key: 'type', header: t('eventsAdmin.colEventType'), render: (d: DeadLetter) => <span className="font-mono text-xs text-heading">{d.event?.type}</span> },
              { key: 'failedAt', header: t('eventsAdmin.colFailedAt'), className: 'hidden sm:table-cell whitespace-nowrap', render: (d: DeadLetter) => <span className="text-xs text-muted">{formatDate(d.failedAt)}</span> },
              { key: 'attempts', header: t('eventsAdmin.colAttempts'), className: 'hidden sm:table-cell', render: (d: DeadLetter) => <span className="text-xs text-muted">{d.attempts}</span> },
              { key: 'error', header: t('eventsAdmin.colError'), render: (d: DeadLetter) => <span className="text-xs text-error break-words">{d.error}</span> },
              { key: 'data', header: t('eventsAdmin.colData'), className: 'hidden lg:table-cell', render: (d: DeadLetter) => <MonoPanel lines={(JSON.stringify(d.event?.data, null, 2) ?? '').split('\n')} className="max-h-32 min-w-[12rem]" /> },
            ]}
          />
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {asking && (
        <Modal
          open
          onClose={close}
          size="md"
          title={t(discarding ? 'eventsAdmin.discardTitle' : 'eventsAdmin.replayTitle')}
          closeOnBackdrop={!busy}
          closeOnEscape={!busy}
          actions={looping && busy ? <button type="button" className={BUTTON} onClick={() => { stopped.current = true; }}>{t('eventsQueues.stop')}</button> : <><button type="button" className={BUTTON} disabled={busy} onClick={close}>{t('eventsAdmin.cancel')}</button><button type="button" className={discarding ? DANGER : PRIMARY} disabled={busy || (needsName && typed !== group)} onClick={() => void run()}>{t(discarding ? 'eventsAdmin.discardConfirm' : 'eventsAdmin.replayConfirm')}</button></>}
        >
          <div className="space-y-3 text-sm text-text">
            <p>{t(discarding ? 'eventsAdmin.discardMessage' : 'eventsAdmin.replayMessage', { what, group })}</p>
            {needsName && (
              <label className="block space-y-1">
                <span className="text-xs text-muted">{t('eventsQueues.typeToConfirm', { group })}</span>
                <input type="text" value={typed} onChange={e => setTyped(e.target.value)} disabled={busy} autoComplete="off" spellCheck={false} aria-label={t('eventsQueues.typeLabel')} placeholder={group} className="w-full text-xs font-mono bg-field border border-field-border text-text rounded px-2 py-1.5 focus:outline-none focus:border-primary" />
              </label>
            )}
            {looping && <p role="status" className="text-xs text-info">{t(discarding ? 'eventsQueues.progressDiscard' : 'eventsQueues.progressReplay', { count: progress ?? 0 })}</p>}
            {askError && <p role="alert" className="text-xs text-error break-words">{askError}</p>}
          </div>
        </Modal>
      )}
    </section>
  );
}

/** The transport: its name, whether it is durable, this copy's id, the copies and the groups; a group with dead letters opens them (`events:admin`). */
export default function DeliveryTab({ transport }: { transport: AsyncResult<EventTransportInfo> }) {
  const { t, formatDate } = useI18n();
  const { hasPermission } = useExtensions();
  const [params, setParams] = useSearchParams();
  const group = params.get('group');
  const canAdmin = hasPermission('events:admin');
  useLiveReload('events:*', transport.refresh);
  const open = (name: string | null) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (name) next.set('group', name);
    else next.delete('group');
    next.delete('deadpage');
    next.delete('deadsize');
    return next;
  }, { replace: true });
  const data = transport.data;
  if (transport.loading && !data) return <SkeletonTable rows={4} columns={6} />;
  if (!data) return <ErrorState title={t('eventsAdmin.transportFailed')} error={transport.error} onRetry={transport.refetch} />;
  return (
    <div className="space-y-4">
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <div><dt className="text-xs text-subtle">{t('eventsAdmin.transportName')}</dt><dd className="font-mono text-heading">{data.name} {data.durable ? <Badge variant="success">{t('eventsAdmin.durable')}</Badge> : <Badge variant="warning">{t('eventsAdmin.notDurableBadge')}</Badge>}</dd></div>
        <div><dt className="text-xs text-subtle">{t('eventsAdmin.instanceId')}</dt><dd className="font-mono text-text">{data.instanceId}</dd></div>
        {data.instances !== undefined && <div><dt className="text-xs text-subtle">{t('eventsAdmin.instances')}</dt><dd className="text-text">{data.instances}</dd></div>}
      </dl>
      {!data.durable && <div role="note" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">{t('eventsAdmin.notDurable')}</div>}
      <h3 className="text-sm font-medium text-heading">{t('eventsAdmin.groupsTitle')}</h3>
      <DataTable
        data={data.groups}
        keyExtractor={g => g.group}
        emptyMessage={<EmptyState message={t('eventsAdmin.noGroups')} />}
        columns={[
          {
            key: 'group',
            header: t('eventsAdmin.colGroup'),
            render: (g: EventGroupStats) => (g.dead > 0 && canAdmin
              ? <button type="button" aria-label={t('eventsAdmin.openDead', { group: g.group })} onClick={() => open(group === g.group ? null : g.group)} className="font-mono text-xs text-accent hover:underline">{g.group}</button>
              : <span className="font-mono text-xs text-heading">{g.group}</span>),
          },
          ...(canAdmin ? [{ key: 'page', header: '', className: 'w-px whitespace-nowrap', render: (g: EventGroupStats) => <Link to={subscriberPath(g.group, 'queues')} aria-label={t('eventsStats.openSubscriberOf', { name: g.group })} className="text-xs text-accent hover:underline">{t('eventsStats.details')}</Link> }] : []),
          { key: 'pattern', header: t('eventsAdmin.colPattern'), className: 'hidden sm:table-cell', render: (g: EventGroupStats) => <span className="font-mono text-xs text-muted">{g.pattern}</span> },
          { key: 'source', header: t('eventsAdmin.colPlugin'), className: 'hidden md:table-cell', render: (g: EventGroupStats) => <SourceName name={g.source} className="text-xs text-muted" /> },
          { key: 'pending', header: t('eventsAdmin.colPending'), render: (g: EventGroupStats) => <span className="text-xs text-text">{g.pending}</span> },
          { key: 'inFlight', header: t('eventsAdmin.colInFlight'), className: 'hidden sm:table-cell', render: (g: EventGroupStats) => <span className="text-xs text-text">{g.inFlight}</span> },
          { key: 'dead', header: t('eventsAdmin.colDead'), render: (g: EventGroupStats) => (g.dead > 0 ? <Badge variant="error">{g.dead}</Badge> : <span className="text-xs text-subtle">0</span>) },
          { key: 'last', header: t('eventsAdmin.colLast'), className: 'hidden md:table-cell whitespace-nowrap', render: (g: EventGroupStats) => <span className="text-xs text-muted">{g.lastDeliveredAt ? formatDate(g.lastDeliveredAt) : '—'}</span> },
        ]}
      />
      {group && (canAdmin
        ? <DeadLetters key={group} group={group} system={data.groups.find(g => g.group === group)?.system} onChanged={transport.refresh} />
        : <p className="text-xs text-muted">{t('eventsAdmin.deadNeedsAdmin')}</p>)}
    </div>
  );
}
