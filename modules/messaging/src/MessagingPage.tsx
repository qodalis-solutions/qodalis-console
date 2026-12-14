import { useCallback, useMemo } from 'react';
import { PageHeader, useConsole, useQueryParams } from '@qodalis/console-kit';
import { CHANNELS } from './api';
import { abilities } from './messagingView';
import { useI18n, type MessageKey } from './i18n';
import { Tabs } from './ui';
import LogTab from './LogTab';
import MessageDetail from './MessageDetail';
import TemplatesTab from './TemplatesTab';
import TemplateEditor from './TemplateEditor';
import ProvidersTab from './ProvidersTab';
import SuppressionsTab from './SuppressionsTab';
import CaptureTab from './CaptureTab';

const KEEPS_PAGE = ['page', 'size', 'message', 'edit', 'editChannel', 'editLanguage'];
const TABS = ['log', 'templates', 'providers', 'suppressions', 'capture'] as const;

/**
 * The Messaging page (`/x/messaging`): the tab in `?tab=` (Log and Capture with `messaging:read`, Templates with
 * `messaging:manage`, Providers and Suppressions with `messaging:admin`), a message in `?message=<id>`, a template
 * in `?edit=<key>&editChannel=&editLanguage=`.
 */
export default function MessagingPage() {
  const { t } = useI18n();
  const { hasPermission } = useConsole();
  const [params, setParams] = useQueryParams();
  const can = useMemo(() => abilities(hasPermission), [hasPermission]);
  const go = useCallback(
    (patch: Record<string, string | undefined>) =>
      setParams(prev => {
        const next = new URLSearchParams(prev);
        // A new filter starts from the first page; opening or closing a message or template and paging keep it
        if (Object.keys(patch).some(key => !KEEPS_PAGE.includes(key))) next.delete('page');
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      }),
    [setParams],
  );
  const tabs = TABS.filter(id => (id === 'log' || id === 'capture' ? can.read : id === 'templates' ? can.manage : can.admin));
  const wanted = params.get('tab');
  const tab = tabs.find(id => id === wanted) ?? tabs[0] ?? 'log';
  const message = params.get('message');
  const templateKey = params.get('edit');
  const channel = CHANNELS.find(c => c === params.get('editChannel'));
  const language = params.get('editLanguage');
  const detail = message || (templateKey && channel && language);

  return (
    <>
      <PageHeader title={t('messaging.title')} subtitle={t('messaging.subtitle')} />
      {!detail && (
        <Tabs tabs={tabs.map(id => ({ id, label: t(`messaging.tab.${id}` as MessageKey) }))} active={tab} label={t('messaging.title')} onChange={id => setParams(() => new URLSearchParams(id === tabs[0] ? {} : { tab: id }))} />
      )}
      <div className="p-4 sm:p-6 space-y-4">
        {message ? (
          <MessageDetail key={message} id={message} can={can} onClose={() => go({ message: undefined })} />
        ) : templateKey && channel && language ? (
          <TemplateEditor key={`${templateKey}/${channel}/${language}`} templateRef={{ key: templateKey, channel, language }} can={can} onClose={() => go({ edit: undefined, editChannel: undefined, editLanguage: undefined })} />
        ) : (
          <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'log' && <LogTab params={params} go={go} />}
            {tab === 'templates' && <TemplatesTab go={go} />}
            {tab === 'providers' && <ProvidersTab />}
            {tab === 'suppressions' && <SuppressionsTab params={params} go={go} />}
            {tab === 'capture' && <CaptureTab can={can} />}
          </div>
        )}
      </div>
    </>
  );
}
