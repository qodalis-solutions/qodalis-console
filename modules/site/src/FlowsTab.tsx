import { useState } from 'react';
import { EmptyState, PluginRequired, ErrorState, Pagination, SkeletonTable, useApi, useAsync, useClampPage, useQueryPaging } from '@qodalis/console-kit';
import { getAutomations, getRecipes } from './actionsApi';
import RecipeDialog from './RecipeDialog';
import AutomationsTable from './Automations';
import { EVENT_RECIPE_EVENTS, flowEditorLink, goTo } from './flowsView';
import { useI18n } from './i18n';
import { ListToolbar, Screen } from './layout';
import NewFlowDialog from './NewFlowDialog';
import type { TabProps } from './SitePanel';
import { BUTTON, PRIMARY_BUTTON } from './ui';

/** Automation → Flows: the flows of this site (made with the flows plugin, scoped to the site), a switch each, and New flow from starters. Shown only when the server has the flows plugin. */
export default function FlowsTab(props: TabProps) {
  const { t } = useI18n();
  if (props.flowsState === 'missing' || props.flowsState === 'noAccess') {
    return (
      <Screen width="list">
        <PluginRequired
          plugin="flows"
          name={t('site.nav.flows')}
          state={props.flowsState}
          title={t('site.flows.offerTitle')}
          text={t('site.flows.offerText')}
        />
      </Screen>
    );
  }
  return props.flowsState === 'ready' ? <FlowsList {...props} /> : null;
}

function FlowsList({ site, flowSteps, flowPermissions, open: openSection }: TabProps) {
  const { t } = useI18n();
  const api = useApi();
  const paging = useQueryPaging();
  const list = useAsync(() => getAutomations(api, site.id, { page: paging.page + 1, size: paging.pageSize }), [api, site.id, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [creating, setCreating] = useState(false);
  const [recipeOpen, setRecipeOpen] = useState(false);
  // the recipes the server has for "when something happens on the site": they replace the starters that do the same
  const recipes = useAsync(() => getRecipes(api).catch(() => ({ items: [] })), [api]);
  const eventRecipes = (recipes.data?.items ?? []).filter(r => r.for.includes('event'));
  const covered = eventRecipes.map(r => r.when?.event ?? EVENT_RECIPE_EVENTS[r.id] ?? '').filter(Boolean);

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={4} label={t('site.flows.loading')} />;
  if (!list.data) return <ErrorState title={t('site.flows.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <Screen width="list">
      <ListToolbar hint={t('site.automations.hint')}>
        {flowPermissions.edit && eventRecipes.length > 0 && <button type="button" className={PRIMARY_BUTTON} onClick={() => setRecipeOpen(true)}>{t('site.flows.doWhen')}</button>}
        {flowPermissions.edit && <button type="button" className={eventRecipes.length > 0 ? BUTTON : PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('site.flows.new')}</button>}
      </ListToolbar>
      <AutomationsTable
        siteId={site.id}
        rows={list.data.items}
        canEdit={flowPermissions.edit}
        canPublish={flowPermissions.publish}
        onChanged={() => void list.refresh()}
        empty={
          <EmptyState
            message={t('site.automations.empty')}
            detail={t('site.automations.emptyHint')}
            action={<span className="flex flex-wrap justify-center gap-2"><button type="button" className={BUTTON} onClick={() => openSection('pages')}>{t('site.automations.fromPage')}</button><button type="button" className={BUTTON} onClick={() => openSection('forms')}>{t('site.automations.fromForm')}</button></span>}
          />
        }
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {recipeOpen && (
        <RecipeDialog
          siteId={site.id}
          target={{ kind: 'event' }}
          onClose={() => setRecipeOpen(false)}
          onDone={() => {
            setRecipeOpen(false);
            void list.refresh();
          }}
        />
      )}
      {creating && (
        <NewFlowDialog
          target={{ siteId: site.id, siteName: site.name }}
          steps={flowSteps}
          coveredEvents={covered}
          onClose={() => setCreating(false)}
          onCreated={id => {
            setCreating(false);
            goTo(flowEditorLink(window.location.pathname, id));
          }}
        />
      )}
    </Screen>
  );
}
