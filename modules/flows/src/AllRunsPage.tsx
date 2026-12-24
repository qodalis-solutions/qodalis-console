import { ExtensionLink, PageHeader } from '@qodalis/console-kit';
import { useI18n } from './i18n';
import RunDetail from './RunDetail';
import RunsTab, { useRunParam } from './RunsTab';
import type { Abilities } from './flowsView';
import { BUTTON } from './ui';

/** `/x/flows/runs`: the runs of every flow, with a flow column and filter; a row opens the run over this page. */
export default function AllRunsPage({ can }: { can: Abilities }) {
  const { t } = useI18n();
  const [runId, openRun] = useRunParam();
  return (
    <>
      <PageHeader title={t('flows.runs.all')} subtitle={t('flows.runs.allSubtitle')} actions={<ExtensionLink to="/" className={BUTTON}>{t('flows.back')}</ExtensionLink>} />
      <div className="p-4 sm:p-6">
        <RunsTab allFlows />
      </div>
      {runId && <RunDetail key={runId} id={runId} can={can} onClose={() => openRun(null)} showFlowLink />}
    </>
  );
}
