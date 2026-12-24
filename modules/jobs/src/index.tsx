import './styles.css';
import { defineExtension, useConsole } from '@qodalis/console-kit';
import JobsPage from './JobsPage';
import JobDetail from './JobDetail';
import { routeOf } from './router';
import JobEditorPage from './definitions/JobEditorPage';
import { failingJobs, jobEntries, useBoundFetch } from './overview';
import { ActiveJobsCard, RunsChartCard } from './OverviewCards';
import { SERVER_PLUGIN } from './serverPlugin';

/** Routes inside the extension: `/` the jobs (filters in the query: `?q=`, `?at=`, …), `/<id>` a job, `/new` and `/<id>/edit` the editor of a runtime job. */
function JobsModule() {
  useBoundFetch();
  const { path } = useConsole();
  const route = routeOf(path);
  if (route.page === 'new') return <JobEditorPage key="new" id={null} />;
  if (route.page === 'edit') return <JobEditorPage key={route.id} id={route.id} />;
  return route.page === 'detail' ? <JobDetail key={route.id} /> : <JobsPage />;
}

export default defineExtension(JobsModule, {
  serverPlugin: SERVER_PLUGIN,
  overview: {
    cards: [
      { id: 'active-jobs', size: 'stat', component: ActiveJobsCard },
      { id: 'runs-24h', size: 'full', component: RunsChartCard },
    ],
    attention: failingJobs,
  },
  palette: jobEntries,
});
