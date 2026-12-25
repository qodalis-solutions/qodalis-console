import { Badge, DataTable, EmptyState, ErrorState, ExtensionLink, NoAccessState, PageHeader, SkeletonTable, useApi, useAsync, useConsole, useLiveReload } from '@qodalis/console-kit';
import { errorMessage, listSources, reloadSource } from './api';
import { NONE } from './flowParts';
import type { Abilities } from './flowsView';
import { useI18n } from './i18n';
import { useState } from 'react';
import { BUTTON } from './ui';
import type { FlowSource } from './types';

/** Faulty items shown at most (the source's error and the notification carry the rest). */
const MAX_FAULTS = 50;

/** The items of a source that are faulty and why (spec section 24): the other items of the source are loaded. */
function Faults({ source }: { source: FlowSource }) {
  const { t } = useI18n();
  // Only the contract's `{ item, message }` entries: anything else is not shown (the source's error says the first message)
  const faults = (source.faults ?? []).filter(f => !!f && typeof f === 'object' && typeof f.message === 'string');
  if (faults.length === 0) return null;
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-xs text-error">{t('flows.sources.faults', { count: faults.length })}</summary>
      <ul className="mt-1 space-y-1">
        {faults.slice(0, MAX_FAULTS).map((f, i) => (
          <li key={`${f.item}:${i}`} className="text-xs break-words">
            <span className="font-mono text-heading">{f.item}</span>
            <span className="text-muted">{': '}</span>
            <span className="text-error">{f.message}</span>
          </li>
        ))}
        {faults.length > MAX_FAULTS && <li className="text-xs text-subtle">{t('flows.sources.faultsMore', { count: faults.length - MAX_FAULTS })}</li>}
      </ul>
    </details>
  );
}

/**
 * `/x/flows/sources` (`flows:admin`): where flows defined in files or in code come from, when each source was loaded and
 * what is wrong with it; Reload loads one source now. A source with an error is highlighted with its message.
 */
export default function SourcesPage({ can }: { can: Abilities }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const list = useAsync(() => listSources(api), [api]);
  useLiveReload('flow:source-error', list.refresh, { delay: 500 });
  const [busy, setBusy] = useState<string | null>(null);
  if (!can.admin) return <NoAccessState permission="flows:admin" />;

  const reload = async (id: string) => {
    setBusy(id);
    try {
      await reloadSource(api, id);
      notify(t('flows.sources.reloaded', { id }), 'success');
      list.refresh();
    } catch (err) {
      notify(errorMessage(err), 'error');
      list.refresh();
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader title={t('flows.sources.title')} subtitle={t('flows.sources.subtitle')} actions={<ExtensionLink to="/" className={BUTTON}>{t('flows.back')}</ExtensionLink>} />
      <div className="p-4 sm:p-6">
        {list.loading && !list.data ? (
          <SkeletonTable rows={3} columns={6} label={t('flows.loading')} />
        ) : !list.data ? (
          <ErrorState title={t('flows.sources.loadFailed')} error={list.error} onRetry={list.refetch} />
        ) : (
          <DataTable
            data={list.data}
            keyExtractor={s => s.id}
            emptyMessage={<EmptyState message={t('flows.sources.empty')} />}
            columns={[
              { key: 'id', header: t('flows.sources.col.id'), render: s => <span data-error={s.error ? 'true' : undefined} className={`font-mono text-xs text-heading ${s.error ? 'rounded bg-error/15 px-1.5 py-0.5 ring-1 ring-error/40' : ''}`}>{s.id}</span> },
              { key: 'title', header: t('flows.sources.col.title'), render: s => <span className="text-sm text-text">{s.title}</span> },
              { key: 'kind', header: t('flows.sources.col.kind'), className: 'hidden sm:table-cell', render: s => <span className="font-mono text-xs text-muted">{s.kind}</span> },
              { key: 'mode', header: t('flows.sources.col.mode'), className: 'hidden md:table-cell', render: s => <Badge variant="neutral">{t(`flows.sources.mode.${s.mode}`)}</Badge> },
              { key: 'flows', header: t('flows.sources.col.flows'), render: s => <span className="text-xs text-muted">{s.flows}</span> },
              { key: 'loaded', header: t('flows.sources.col.lastLoaded'), className: 'hidden md:table-cell', render: s => <span className="text-xs text-muted whitespace-nowrap">{s.lastLoadedAt ? formatDate(s.lastLoadedAt) : t('flows.sources.never')}</span> },
              {
                key: 'status',
                header: t('flows.sources.col.status'),
                render: s => (s.error || s.faults?.length
                  ? <>{s.error && <span role="alert" className="text-xs text-error break-words">{s.error}</span>}<Faults source={s} /></>
                  : <span className="text-xs text-subtle">{s.lastLoadedAt ? t('flows.sources.ok') : NONE}</span>),
              },
              { key: 'actions', header: '', className: 'w-px whitespace-nowrap', render: s => <button type="button" className={BUTTON} disabled={busy === s.id} aria-label={`${t('flows.sources.reload')}: ${s.id}`} onClick={() => void reload(s.id)}>{t('flows.sources.reload')}</button> },
            ]}
          />
        )}
      </div>
    </>
  );
}
