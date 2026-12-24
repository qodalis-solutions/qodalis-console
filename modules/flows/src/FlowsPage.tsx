import { useCallback, useMemo } from 'react';
import { ExtensionLink, NoAccessState, PageHeader, useApi, useAsync, useConsole, useQueryParams } from '@qodalis/console-kit';
import { getSteps } from './api';
import { abilities } from './flowsView';
import { useI18n } from './i18n';
import ListPage from './ListPage';
import { BUTTON } from './ui';

const KEEPS_PAGE = ['page', 'size'];

/**
 * Stands where a page of a later task of the plan (`docs/superpowers/plans/2026-12-24-flows-and-events.md`) goes: the
 * route exists so links from the list work, and says so instead of showing a half-built page.
 */
function Later({ task }: { task: string }) {
  const { t } = useI18n();
  return (
    <div className="p-4 sm:p-6 space-y-3" data-testid="later-page" data-task={task}>
      <h3 className="text-sm font-medium text-heading">{t('flows.later.title')}</h3>
      <p className="text-xs text-muted">{t('flows.later.message')}</p>
      <ExtensionLink to="/" className={`inline-block ${BUTTON}`}>{t('flows.back')}</ExtensionLink>
    </div>
  );
}

/**
 * The Flows page (`/x/flows`): the list at `/`; `/new`, `/<id>/edit` (builder), `/<id>` (detail) and `/import` are
 * pages of later tasks and show a notice for now.
 */
export default function FlowsPage() {
  const { t } = useI18n();
  const api = useApi();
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
  // the plugin is missing (`SERVER_PLUGIN.api`). Later pages (the builder) use its answer.
  useAsync(() => (can.read ? getSteps(api) : Promise.resolve([])), [api, can.read]);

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
  // Plan tasks: 13 builder, 14 detail and runs, 14b import
  if (segments[0] === 'new' && segments.length === 1) return <Later task="13" />;
  if (segments[0] === 'import' && segments.length === 1) return <Later task="14b" />;
  if (segments[1] === 'edit') return <Later task="13" />;
  return <Later task="14" />;
}
