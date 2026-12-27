import { useCallback, useEffect, useMemo, useRef, useState, useInsertionEffect } from 'react';
import { ErrorBoundary, NoAccessState, PageHeader, useApi, useConsole, useQueryParams, useServerEvents } from '@qodalis/console-kit';
import { getMyWorkCount, listProjects } from './api';
import { FLOW_TASK_EVENTS } from './myWorkModel';
import BoardTab from './BoardTab';
import { TasksContext, type TasksContextValue } from './context';
import { useI18n } from './i18n';
import ListTab from './ListTab';
import MyWorkTab from './MyWorkTab';
import NewTaskDialog from './NewTaskDialog';
import ProjectSettings from './ProjectSettings';
import ProjectsTab from './ProjectsTab';
import TaskDrawer from './TaskDrawer';
import { abilities, projectAbilities, taskRefFrom } from './taskView';
import { PRIMARY_BUTTON, Tabs } from './ui';
import type { Project } from './types';

const TABS = ['mywork', 'board', 'list', 'projects'] as const;
type TabId = (typeof TABS)[number];
const PATHS: Record<TabId, string> = { mywork: '/', board: '/board', list: '/list', projects: '/projects' };

/** The Tasks page (`/x/tasks`): My work at `/`, `/board`, `/list`, `/projects` and `/projects/<KEY>`; a task opens in a drawer at `?task=<ref>`. */
export default function TasksPage() {
  const { t } = useI18n();
  const { path } = useConsole();
  return <ErrorBoundary variant="page" label={t('tasks.title')} resetKeys={[path.split(/[?#]/)[0]]}><TasksRouter /></ErrorBoundary>;
}

function TasksRouter() {
  const { t } = useI18n();
  const api = useApi();
  const { path, navigate, hasPermission } = useConsole();
  const [params] = useQueryParams();
  const can = useMemo(() => abilities(hasPermission), [hasPermission]);
  const pathname = path.split(/[?#]/)[0] || '/';
  const segments = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const tab: TabId = (TABS as readonly string[]).includes(segments[0] === undefined ? 'mywork' : segments[0]) ? ((segments[0] ?? 'mywork') as TabId) : 'mywork';
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [version, setVersion] = useState(0);
  const [attention, setAttention] = useState(0);
  const [creating, setCreating] = useState(false);

  const reloadProjects = useCallback(() => {
    listProjects(api, { archived: 'all', size: 100 }).then(page => setProjects(page.items), () => setProjects(prev => prev ?? []));
  }, [api]);
  useEffect(() => { if (can.use) reloadProjects(); }, [can.use, reloadProjects]);
  useServerEvents('task:project-changed', reloadProjects, 800);

  const loadAttention = useCallback(() => {
    getMyWorkCount(api).then(answer => setAttention(answer.total), () => undefined);
  }, [api]);
  useEffect(() => { if (can.use) loadAttention(); }, [can.use, loadAttention, version]);
  useServerEvents('task:*', loadAttention, 1500);
  useServerEvents(FLOW_TASK_EVENTS, loadAttention, 1500);

  // Read through refs so that setQuery (and the openTask built on it) keeps one identity: the board's cards are memoized on it
  // Written in an insertion effect, which runs before every ordinary effect of the tree: a tab's own first effect (the board putting
  // its project in the URL) runs before an ordinary effect of this parent would, and would then write the query onto the path of
  // the tab that was open before
  const live = useRef({ params, pathname, navigate });
  useInsertionEffect(() => { live.current = { params, pathname, navigate }; });
  const setQuery = useCallback((patch: Record<string, string | undefined>, push = false) => {
    const { params, pathname, navigate } = live.current;
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const text = next.toString();
    navigate(text ? `${pathname}?${text}` : pathname, { replace: !push });
  }, []);

  const go = useCallback((to: string) => live.current.navigate(to), []);
  const openTask = useCallback((ref: string) => setQuery({ task: ref }, true), [setQuery]);
  const closeTask = useCallback(() => setQuery({ task: undefined }), [setQuery]);
  const changed = useCallback(() => setVersion(v => v + 1), []);
  const value = useMemo<TasksContextValue>(() => ({
    can,
    projects,
    reloadProjects,
    params,
    setQuery,
    go,
    openTask,
    closeTask,
    changed,
    refreshAttention: loadAttention,
    version,
  }), [can, projects, reloadProjects, params, setQuery, go, openTask, closeTask, changed, loadAttention, version]);

  if (!can.use) return <NoAccessState permission="tasks:use" />;

  const taskRef = taskRefFrom(params.get('task'));
  const settingsKey = tab === 'projects' && segments[1] ? segments[1] : null;
  const canCreate = (projects ?? []).some(p => projectAbilities(p).write);
  const tabItems = TABS.map(id => ({ id, label: t(`tasks.tab.${id === 'mywork' ? 'mywork' : id}` as const), ...(id === 'mywork' ? { count: attention } : {}) }));
  const pick = (id: string) => {
    const keep = (id === 'board' || id === 'list') && params.get('project') ? `?project=${encodeURIComponent(params.get('project')!)}` : '';
    navigate(`${PATHS[id as TabId]}${keep}`);
  };

  return (
    <TasksContext.Provider value={value}>
      <PageHeader
        title={t('tasks.title')}
        subtitle={t('tasks.subtitle')}
        actions={canCreate ? <button type="button" className={PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('tasks.new.button')}</button> : undefined}
      />
      <div className="space-y-4 p-4 sm:p-6">
        <Tabs tabs={tabItems} active={tab} onChange={pick} label={t('tasks.tabs')} />
        <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
          <ErrorBoundary variant="section" label={t(`tasks.tab.${tab}` as const)} resetKeys={[tab, settingsKey]}>
            {tab === 'mywork' && <MyWorkTab />}
            {tab === 'board' && <BoardTab />}
            {tab === 'list' && <ListTab />}
            {tab === 'projects' && (settingsKey ? <ProjectSettings key={settingsKey} projectKey={settingsKey} /> : <ProjectsTab />)}
          </ErrorBoundary>
        </div>
      </div>
      {taskRef && <ErrorBoundary variant="section" label={t('tasks.drawer.title')} resetKeys={[taskRef]}><TaskDrawer taskRef={taskRef} /></ErrorBoundary>}
      {creating && <NewTaskDialog project={params.get('project')} onClose={() => setCreating(false)} />}
    </TasksContext.Provider>
  );
}
