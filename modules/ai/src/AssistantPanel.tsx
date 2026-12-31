import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorState, Spinner, useApi, useAsync, useConsole, type ConsoleExtensionContext } from '@qodalis/console-kit';
import Composer from './Composer';
import EmptyState from './EmptyState';
import { ArrowDownIcon, HistoryIcon, PlusIcon } from './icons';
import { AtEndContext, useFollowEnd } from './useFollowEnd';
import MessageList from './MessageList';
import { createConversation, errorMessage, getStatus, listConversations, withMessage, type Attachment, type MessageContext, type Status } from './api';
import { useConversation } from './useConversation';
import { useI18n } from './i18n';

/** The conversation the panel shows, kept per person in this browser; the History page hands one over through it. */
export const activeKey = (userId: string) => `qd_ai_conversation:${userId}`;
/** Fired on `window` (with the conversation id as `detail`) when another part of the Console wants the panel to show a conversation. */
export const OPEN_EVENT = 'qd-ai-open';
/** Whether this person has read what leaves the server (spec §10). */
const noticeKey = (userId: string) => `qd_ai_notice:${userId}`;

/** Below this share of the day's budget the panel says how much is left. */
const BUDGET_WARNING = 20;
const RECENT = 8;
const ICON_BUTTON = 'shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-control hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const PAGE_POLL_MS = 1000;

const readActive = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeActive = (key: string, id: string | null) => {
  try {
    if (id) localStorage.setItem(key, id);
    else localStorage.removeItem(key);
  } catch {
    // storage unavailable: the panel starts empty next time
  }
};

/** What the page behind the panel publishes (`usePageContext`), read again every second: the Console has no event for it. */
function usePage(context: ConsoleExtensionContext) {
  const [page, setPage] = useState(() => context.page());
  useEffect(() => {
    const read = () => setPage(prev => {
      const next = context.page();
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    read();
    const timer = setInterval(read, PAGE_POLL_MS);
    return () => clearInterval(timer);
  }, [context]);
  return page;
}

function Recent({ active, onPick, onAll }: { active: string | null; onPick(id: string): void; onAll(): void }) {
  const { t } = useI18n();
  const api = useApi();
  const context = useConsole();
  const { data, loading, error } = useAsync(() => listConversations(api, { page: 1, size: RECENT }), [api]);
  return (
    <div className="border-b border-border p-2 text-sm">
      {loading && <Spinner />}
      {error && <p role="alert" className="text-xs text-error">{error}</p>}
      {data && data.items.length === 0 && <p className="px-1 text-xs text-muted">{t('history.none')}</p>}
      <ul>
        {data?.items.map(c => (
          <li key={c.id}>
            <button type="button" aria-current={c.id === active ? 'true' : undefined} onClick={() => onPick(c.id)} className={`block w-full truncate rounded px-2 py-1 text-left hover:bg-control ${c.id === active ? 'text-accent' : ''}`}>{c.title || t('untitled')}</button>
          </li>
        ))}
      </ul>
      <a href={context.hrefFor?.('/x/ai') ?? '/x/ai'} onClick={e => { e.preventDefault(); onAll(); }} className="mt-1 block px-2 text-xs text-accent underline">{t('history.all')}</a>
    </div>
  );
}

/**
 * The assistant's panel: the conversation (kept across pages and reloads, and followed live), its approvals, the composer
 * and, when the model is short of the day's budget, how much is left. The panel itself decides nothing the server does not
 * allow: what is offered follows the server's answers.
 */
export default function AssistantPanel() {
  const context = useConsole();
  const api = useApi();
  const { t } = useI18n();
  const key = activeKey(context.user.id);
  const [active, setActive] = useState<string | null>(() => readActive(key));
  const [recent, setRecent] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const status = useAsync<Status>(() => withMessage(getStatus(api)), [api]);
  const page = usePage(context);
  const [dismissed, setDismissed] = useState<string | null>(null);

  const choose = useCallback((id: string | null) => {
    writeActive(key, id);
    setActive(id);
    setSendError(null);
    setRecent(false);
  }, [key]);
  // A change refetches the page by itself when it subscribed to "data changed"; a page that did not is shown again once,
  // when the turn ends (or the panel closes first), if it is still the page in view: the route that needed it is kept
  const needsReload = useRef<string | null>(null);
  const reloadIfStillInView = () => {
    const route = needsReload.current;
    needsReload.current = null;
    if (route !== null && context.page().route === route) context.reloadPage?.();
  };
  const reloadRef = useRef(reloadIfStillInView);
  useEffect(() => { reloadRef.current = reloadIfStillInView; });
  useEffect(() => () => reloadRef.current(), []);
  const conversation = useConversation(active, {
    onChanged: () => {
      let heard = false;
      try {
        heard = context.notifyDataChanged?.() ?? false;
      } catch {
        // The signal is a courtesy: whatever fails in a listener, the result is still shown
      }
      if (!heard) needsReload.current = context.page().route;
    },
    onTurnEnd: reloadIfStillInView,
    onMissing: () => choose(null),
  });
  const { view } = conversation;
  const { area: scrollArea, onScroll, jump, behind, isAtEnd } = useFollowEnd(view.items, active);
  const [noticeSeen, setNoticeSeen] = useState(() => readActive(noticeKey(context.user.id)) === '1');
  const acknowledge = () => {
    writeActive(noticeKey(context.user.id), '1');
    setNoticeSeen(true);
  };
  // Another part of the Console (History) hands over a conversation
  useEffect(() => {
    const open = () => setActive(readActive(key));
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, [key]);

  const chipPage = page.page;
  const chipKey = chipPage ? `${chipPage.plugin}/${chipPage.kind}/${chipPage.id}` : null;
  const chip = chipPage && chipKey !== dismissed ? chipPage : undefined;
  const messageContext = useMemo((): MessageContext => ({ route: page.route, ...(chip ? { page: { plugin: chip.plugin, kind: chip.kind, id: chip.id, title: chip.title } } : {}) }), [page.route, chip]);

  async function send(text: string, attachments: Attachment[]): Promise<boolean> {
    setSendError(null);
    setSending(true);
    jump();
    try {
      let id = active;
      if (!id) {
        id = (await createConversation(api)).id;
        conversation.adopt(id);
        writeActive(key, id);
        setActive(id);
      }
      return await conversation.send(id, text, { context: messageContext, attachments });
    } catch (error) {
      setSendError(errorMessage(error));
      return false;
    } finally {
      setSending(false);
    }
  }

  if (status.loading && !status.data) return <div className="flex justify-center p-6"><Spinner /></div>;
  if (status.error || !status.data) return <div className="p-3"><ErrorState title={status.error ?? t('error.generic')} onRetry={status.refetch} /></div>;
  const server = status.data;
  if (!server.configured) {
    return (
      <div className="space-y-3 p-4 text-sm text-text">
        <p>{t('notConfigured')}</p>
        {server.canAdmin && (
          <a href={context.hrefFor?.('/plugins/ai') ?? '/plugins/ai'} onClick={e => { e.preventDefault(); context.openRoute?.('/plugins/ai'); }} className="text-accent underline">{t('setUp')}</a>
        )}
      </div>
    );
  }

  const restarting = conversation.restarting;
  // A turn that waits for an approval can still be ended (Stop closes its open calls); nothing is sent meanwhile
  const running = !restarting && (view.status === 'running' || view.status === 'waiting_approval');
  const budget = view.usage ?? server.budget;
  const left = budget && budget.dailyLimit > 0 ? Math.max(0, Math.round(100 - (budget.usedToday / budget.dailyLimit) * 100)) : null;
  const refusal = view.error && view.error.code !== 'limit' ? view.error : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-3 py-2 text-xs">
        <span title={view.title ?? t('new')} className={`min-w-0 flex-1 truncate ${view.title ? 'text-text' : 'text-muted'}`}>{view.title ?? t('new')}</span>
        <button type="button" aria-expanded={recent} aria-label={t('recent')} title={t('recent')} onClick={() => setRecent(!recent)} className={ICON_BUTTON}><HistoryIcon /></button>
        <button type="button" aria-label={t('new')} title={t('new')} onClick={() => choose(null)} className={ICON_BUTTON}><PlusIcon /></button>
      </div>
      {recent && <Recent active={active} onPick={choose} onAll={() => { setRecent(false); context.openRoute?.('/x/ai'); }} />}
      {!noticeSeen && (
        <div role="note" className="flex shrink-0 items-start gap-2 border-b border-border bg-control px-3 py-2 text-xs text-text">
          <p className="flex-1">{t('notice')}</p>
          <button type="button" onClick={acknowledge} className="rounded bg-control-hover px-2 py-1 text-text hover:bg-border">{t('notice.ok')}</button>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
      <div ref={scrollArea} onScroll={onScroll} data-testid="ai-scroll" className="h-full overflow-y-auto">
      <AtEndContext.Provider value={isAtEnd}>
      <div>
        {conversation.loading && <div className="flex justify-center p-4"><Spinner /></div>}
        {conversation.loadError != null && <div className="p-3"><ErrorState title={errorMessage(conversation.loadError)} onRetry={() => { void conversation.reload(); }} /></div>}
        {view.items.length === 0 && !conversation.loading && conversation.loadError == null && (
          <EmptyState page={chip && messageContext.page ? messageContext.page : undefined} disabled={sending || restarting} onPick={text => void send(text, [])} />
        )}
        <MessageList
          view={view}
          autoScroll={false}
          capabilities={server.assistant?.capabilities}
          onDecide={(approval, decision) => conversation.decide(approval, decision)}
        />
        {conversation.restarting && <p role="status" className="px-3 pb-3 text-xs text-warning">{t('restarting')}</p>}
        {view.status === 'interrupted' && (
          <div className="flex items-center gap-2 px-3 pb-3 text-xs text-muted">
            <span>{t('interrupted')}</span>
            <button type="button" onClick={() => void conversation.resume().catch(error => setSendError(errorMessage(error)))} className="rounded bg-control px-2 py-1 text-text hover:bg-control-hover">{t('continue')}</button>
          </div>
        )}
        {view.error?.code === 'limit' && <p role="status" className="px-3 pb-3 text-xs text-muted">{view.error.message || t('limit')}</p>}
        {refusal && <p role="alert" className="px-3 pb-3 text-xs text-error break-words">{refusal.message || t('error.generic')}</p>}
      </div>
      </AtEndContext.Provider>
      </div>
      {behind && (
        <button type="button" onClick={jump} className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-surface px-3 py-1 text-xs text-text shadow-lg hover:bg-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {t('newMessages')}<ArrowDownIcon width={12} height={12} />
        </button>
      )}
      </div>
      {left !== null && left < BUDGET_WARNING && <p role="status" className="shrink-0 border-t border-border px-3 py-1 text-xs text-warning">{t('budget.left', { percent: left })}</p>}
      {sendError && <p role="alert" className="shrink-0 px-3 py-1 text-xs text-error break-words">{sendError}</p>}
      <Composer
        running={running}
        disabled={restarting}
        capabilities={server.assistant?.capabilities}
        chip={chip && messageContext.page ? messageContext.page : undefined}
        onRemoveChip={() => setDismissed(chipKey)}
        onSend={send}
        onStop={() => void conversation.stop().catch(error => setSendError(errorMessage(error)))}
      />
    </div>
  );
}
