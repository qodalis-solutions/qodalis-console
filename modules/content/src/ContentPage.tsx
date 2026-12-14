import { useCallback, useMemo } from 'react';
import { PageHeader, useAsync, useApi, useConsole, useQueryParams } from '@qodalis/console-kit';
import { getStats } from './api';
import { abilities } from './contentView';
import { useI18n, type MessageKey } from './i18n';
import { Tabs } from './ui';
import ArticlesTab from './ArticlesTab';
import ArticleEditor from './ArticleEditor';
import SourcesTab from './SourcesTab';
import CommentsTab from './CommentsTab';
import SettingsTab from './SettingsTab';

const KEEPS_PAGE = ['page', 'size', 'article', 'revpage', 'revsize'];
const TABS = ['articles', 'sources', 'comments', 'settings'] as const;
type TabId = (typeof TABS)[number];

/**
 * The Content page (`/x/content`): the tab in `?tab=` (Articles; Sources with `content:sources`, Comments with
 * `comments:moderate`, Settings with `content:admin`), the editor in `?article=<id>` or `?article=new`.
 */
export default function ContentPage() {
  const { t } = useI18n();
  const api = useApi();
  const { hasPermission } = useConsole();
  const [params, setParams] = useQueryParams();
  const can = useMemo(() => abilities(hasPermission), [hasPermission]);
  const stats = useAsync(() => getStats(api), [api]);

  const go = useCallback(
    (patch: Record<string, string | undefined>) =>
      setParams(prev => {
        const next = new URLSearchParams(prev);
        // A new filter starts from the first page; opening or closing the editor and paging keep it
        if (Object.keys(patch).some(key => !KEEPS_PAGE.includes(key))) next.delete('page');
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      }),
    [setParams],
  );

  const tabs = TABS.filter(id => id === 'articles' || (id === 'sources' && can.sources) || (id === 'comments' && can.moderate) || (id === 'settings' && can.admin));
  const wanted = params.get('tab');
  const tab: TabId = tabs.find(id => id === wanted) ?? 'articles';
  const article = params.get('article');
  const pending = stats.data?.pendingComments ?? 0;

  const switchTab = (id: string) => setParams(() => new URLSearchParams(id === 'articles' ? {} : { tab: id }));

  return (
    <>
      <PageHeader title={t('content.title')} subtitle={t('content.subtitle')} />
      {!article && (
        <Tabs
          tabs={tabs.map(id => ({ id, label: id === 'comments' && pending > 0 ? `${t('content.tab.comments')} (${pending})` : t(`content.tab.${id}` as MessageKey) }))}
          active={tab}
          label={t('content.title')}
          onChange={switchTab}
        />
      )}
      <div className="p-4 sm:p-6 space-y-4">
        {article ? (
          <ArticleEditor
            key={article}
            id={article}
            can={can}
            onClose={() => go({ article: undefined })}
            onOpen={id => go({ article: id })}
          />
        ) : (
          <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'articles' && <ArticlesTab params={params} go={go} can={can} onChanged={stats.refresh} />}
            {tab === 'sources' && <SourcesTab can={can} />}
            {tab === 'comments' && <CommentsTab params={params} go={go} can={can} onChanged={stats.refresh} />}
            {tab === 'settings' && <SettingsTab />}
          </div>
        )}
      </div>
    </>
  );
}
