import { PageHeader, Tabs, tabId, useApi, useAsync, useConsole, useQueryParams } from '@qodalis/console-kit';
import HistoryTab from './HistoryTab';
import UsageTab from './UsageTab';
import { getStatus } from './api';
import { useI18n } from './i18n';

const PREFIX = 'ai';
const TABS = ['history', 'usage'] as const;
type Tab = (typeof TABS)[number];

/** The page of the assistant (`/x/ai`): History and Usage, and for `ai:admin` the link to the plugin's settings. The panel is its other part. */
export default function AiPage() {
  const { t } = useI18n();
  const api = useApi();
  const context = useConsole();
  const [params, setParams] = useQueryParams();
  const tab: Tab = params.get('tab') === 'usage' ? 'usage' : 'history';
  const status = useAsync(() => getStatus(api), [api]);
  const select = (next: string) => setParams(() => (next === 'history' ? new URLSearchParams() : new URLSearchParams({ tab: next })));

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          status.data?.canAdmin ? (
            <a href={context.hrefFor?.('/plugins/ai') ?? '/plugins/ai'} onClick={e => { e.preventDefault(); context.openRoute?.('/plugins/ai'); }} className="rounded-lg bg-control px-3 py-1.5 text-xs text-text hover:bg-control-hover">
              {t('settings')}
            </a>
          ) : undefined
        }
      />
      <div className="px-4 pt-3 sm:px-6">
        <Tabs label={t('tabs')} idPrefix={PREFIX} active={tab} onChange={select} tabs={TABS.map(id => ({ id, label: t(`tab.${id}`) }))} />
      </div>
      <div role="tabpanel" aria-labelledby={tabId(PREFIX, tab)}>
        {tab === 'history' ? <HistoryTab /> : <UsageTab />}
      </div>
    </div>
  );
}
