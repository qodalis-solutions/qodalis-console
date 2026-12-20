import { useState } from 'react';
import { Badge, DataTable, EmptyState, errorText, useApi, useConsole } from '@qodalis/console-kit';
import { reloadDefinitionSource, type DefinitionSource } from './api';
import { useI18n } from './i18n';
import { sourceTitle } from './reportsView';
import { BUTTON } from './ui';

type OriginFields = { origin?: string; originSource?: string; originDetail?: string; originTitle?: string };

/** The origin of a report: "From <source title>" (or "From code" / "Console"), the detail as its tooltip. */
export function OriginBadge({ report, sources }: { report: OriginFields; sources?: DefinitionSource[] | null }) {
  const { t } = useI18n();
  if (report.originSource && report.origin === 'code') {
    return <span title={report.originDetail}><Badge variant="info">{t('reports.origin.from', { source: sourceTitle(report.originSource, sources, report.originTitle) })}</Badge></span>;
  }
  if (report.origin === 'code') return <span title={report.originDetail}><Badge variant="info">{t('reports.origin.code')}</Badge></span>;
  return <Badge variant="neutral">{t('reports.origin.ui')}</Badge>;
}

/** The "Definition sources" panel (`reports:admin`): kind, mode, count, last load, error, and Reload for each. */
export default function SourcesPanel({ sources, onChanged }: { sources: DefinitionSource[]; onChanged: () => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const [busy, setBusy] = useState<string | null>(null);

  const reload = async (source: DefinitionSource) => {
    setBusy(source.id);
    try {
      await reloadDefinitionSource(api, source.id);
      notify(t('reports.sources.reloaded', { title: source.title }), 'success');
    } catch (err) {
      notify(`${t('reports.sources.reloadFailed')}: ${errorText(err)}`, 'error');
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  return (
    <section aria-label={t('reports.sources.tab')} className="space-y-3">
      <p className="text-xs text-subtle">{t('reports.sources.hint')}</p>
      <DataTable
        data={sources}
        keyExtractor={s => s.id}
        emptyMessage={<EmptyState message={t('reports.sources.empty')} />}
        columns={[
          { key: 'title', header: t('reports.sources.col.title'), render: s => <span className="font-medium text-heading" title={s.id}>{s.title}</span> },
          { key: 'kind', header: t('reports.sources.col.kind'), className: 'hidden sm:table-cell', render: s => <span className="text-xs text-muted">{s.kind}</span> },
          { key: 'mode', header: t('reports.sources.col.mode'), render: s => <Badge variant={s.mode === 'seed' ? 'neutral' : 'info'}>{t(`reports.sources.mode.${s.mode}`)}</Badge> },
          { key: 'reports', header: t('reports.sources.col.reports'), render: s => <span className="text-xs text-muted">{s.reports}</span> },
          { key: 'loaded', header: t('reports.sources.col.loaded'), className: 'hidden md:table-cell', render: s => <span className="text-xs text-muted whitespace-nowrap">{s.lastLoadedAt ? formatDate(s.lastLoadedAt) : t('reports.sources.never')}</span> },
          {
            key: 'error',
            header: t('reports.sources.col.error'),
            render: s => (s.error ? <span role="alert" title={s.error} className="block max-w-[14rem] xl:max-w-[26rem] truncate text-xs text-error">{s.error}</span> : <span className="text-xs text-subtle">—</span>),
          },
          {
            key: 'actions',
            header: '',
            className: 'w-px',
            render: s => <button type="button" className={BUTTON} disabled={busy === s.id} aria-label={`${t('reports.sources.reload')}: ${s.title}`} onClick={() => void reload(s)}>{t('reports.sources.reload')}</button>,
          },
        ]}
      />
    </section>
  );
}
