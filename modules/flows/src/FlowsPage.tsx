import { useCallback, useMemo } from 'react';
import { ErrorBoundary, NoAccessState, PageHeader, useConsole, useQueryParams } from '@qodalis/console-kit';
import ActionEditorPage from './actions/ActionEditor';
import ActionsPage from './actions/ActionsPage';
import AllRunsPage from './AllRunsPage';
import BuilderPage from './builder/BuilderPage';
import DetailPage from './DetailPage';
import { useStepCatalog } from './catalog';
import { abilities } from './flowsView';
import { useI18n } from './i18n';
import ImportPage from './ImportPage';
import ListPage from './ListPage';
import TaskPage from './tasks/TaskPage';
import TasksPage from './tasks/TasksPage';
import SourcesPage from './SourcesPage';
import StatsPage from './StatsPage';

const KEEPS_PAGE = ['page', 'size'];

/**
 * The Flows page (`/x/flows`): the list at `/` and the builder at `/new` and `/<id>/edit`; `/import`, `/overview` (the health of the flows), `/runs`
 * (every flow's runs), `/actions` (custom actions: the list, `/actions/new`, `/actions/<name>`) and `/<id>` (the detail,
 * `?tab=`, `?run=`).
 */
/** The page inside a boundary: a render error in one view shows a message with Retry instead of a blank page; going elsewhere clears it. */
export default function FlowsPage() {
  const { t } = useI18n();
  const { path } = useConsole();
  return <ErrorBoundary variant="page" label={t('flows.title')} resetKeys={[path]}><FlowsRouter /></ErrorBoundary>;
}

function FlowsRouter() {
  const { t } = useI18n();
  const { path, navigate, hasPermission } = useConsole();
  const [params, setParams] = useQueryParams();
  const can = useMemo(() => abilities(hasPermission), [hasPermission]);
  const segments = path.split(/[?#]/)[0].split('/').filter(Boolean).map(decodeURIComponent);
  const open = useCallback((to: string) => navigate(to), [navigate]);
  const go = useCallback(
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

  // The step catalog is the page's first request: a server without the plugin answers it 404, and the Console then says
  // the plugin is missing (`SERVER_PLUGIN.api`). The builder uses the same (cached) answer.
  useStepCatalog(can.read);

  if (!can.read) return <NoAccessState permission="flows:read" />;

  if (segments.length === 0) {
    return (
      <>
        <PageHeader title={t('flows.title')} subtitle={t('flows.subtitle')} />
        <div className="p-4 sm:p-6">
          <ListPage params={params} go={go} can={can} open={open} />
        </div>
      </>
    );
  }
  if (segments[0] === 'new' && segments.length === 1) return <BuilderPage key="new" id={null} can={can} go={open} />;
  if (segments[0] === 'import' && segments.length === 1) return <ImportPage can={can} go={open} />;
  if (segments[1] === 'edit') return <BuilderPage key={segments[0]} id={segments[0]} can={can} go={open} />;
  if (segments[0] === 'tasks') {
    if (segments.length === 1) return <TasksPage params={params} go={go} can={can} open={open} />;
    if (segments.length === 2) return <TaskPage key={segments[1]} id={segments[1]} can={can} />;
  }
  if (segments[0] === 'actions') {
    if (segments.length === 1) return <ActionsPage params={params} go={go} can={can} open={open} />;
    if (segments.length === 2) return <ActionEditorPage key={`${segments[1]}:${params.get('from') ?? ''}`} name={segments[1] === 'new' ? null : segments[1]} from={segments[1] === 'new' ? params.get('from') : null} can={can} go={open} />;
  }
  if (segments[0] === 'sources' && segments.length === 1) return <SourcesPage can={can} />;
  if (segments[0] === 'overview' && segments.length === 1) return <StatsPage can={can} />;
  if (segments[0] === 'runs' && segments.length === 1) return <AllRunsPage can={can} />;
  return <DetailPage key={segments[0]} id={segments[0]} can={can} open={open} />;
}
