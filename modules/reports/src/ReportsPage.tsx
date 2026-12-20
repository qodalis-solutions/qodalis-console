import { useCallback, useMemo } from 'react';
import { NoAccessState, PageHeader, useAsync, useApi, useConsole, useQueryParams } from '@qodalis/console-kit';
import { getCapabilities, getDefinitionSources } from './api';
import { useI18n } from './i18n';
import ListPage from './ListPage';
import { abilities } from './reportsView';
import SourcesPanel from './SourcesPanel';
import { Tabs } from './ui';
import ReportBuilder from './ReportBuilder';
import ReportViewer from './ReportViewer';

const KEEPS_PAGE = ['page', 'size'];

/**
 * The Reports page (`/x/reports`): the list at `/`, a report at `/<id>` (`?tab=runs|schedules`, `?run=<runId>`,
 * `?p.<parameter>=…` the share link), the builder at `/new` and `/<id>/edit`.
 */
export default function ReportsPage() {
  const { t } = useI18n();
  const api = useApi();
  const { path, navigate, hasPermission } = useConsole();
  const [params, setParams] = useQueryParams();
  const can = useMemo(() => abilities(hasPermission), [hasPermission]);
  const caps = useAsync(() => getCapabilities(api), [api]);
  // Admin only; null for a server that does not have definition sources (404) or a user who may not see them
  const sourcesLoad = useAsync(() => (can.admin ? getDefinitionSources(api) : Promise.resolve(null)), [api, can.admin]);
  const sources = sourcesLoad.data ?? null;

  const segments = path.split(/[?#]/)[0].split('/').filter(Boolean).map(decodeURIComponent);
  const go = useCallback((to: string) => navigate(to), [navigate]);
  const goList = useCallback(
    (patch: Record<string, string | undefined>) =>
      setParams(prev => {
        const next = new URLSearchParams(prev);
        // A new filter starts from the first page; paging keeps it
        if (Object.keys(patch).some(key => !KEEPS_PAGE.includes(key))) next.delete('page');
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      }),
    [setParams],
  );

  if (!can.read) return <NoAccessState permission="reports:read" />;
  const announced = caps.data ?? { formats: [], queuedFormats: [], timeoutSeconds: 60, schedules: false, delivery: [], builder: false, attachments: false };

  if (segments.length === 0) {
    return (
      <>
        <PageHeader title={t('reports.title')} subtitle={t('reports.subtitle')} />
        {sources && (
          <Tabs
            tabs={[{ id: 'reports', label: t('reports.title') }, { id: 'sources', label: t('reports.sources.tab') }]}
            active={params.get('view') === 'sources' ? 'sources' : 'reports'}
            label={t('reports.title')}
            onChange={view => goList({ view: view === 'sources' ? 'sources' : undefined })}
          />
        )}
        <div className="p-4 sm:p-6">
          {sources && params.get('view') === 'sources' ? <SourcesPanel sources={sources} onChanged={sourcesLoad.refresh} /> : <ListPage params={params} go={goList} can={can} open={go} sources={sources} />}
        </div>
      </>
    );
  }
  if (segments[0] === 'new' && segments.length === 1) return <ReportBuilder key="new" id={null} can={can} caps={announced} go={go} />;
  if (segments[1] === 'edit') return <ReportBuilder key={segments[0]} id={segments[0]} can={can} caps={announced} go={go} />;
  return <ReportViewer key={segments[0]} id={segments[0]} can={can} caps={announced} go={go} sources={sources} />;
}
