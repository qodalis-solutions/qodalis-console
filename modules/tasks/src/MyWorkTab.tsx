import { useState } from 'react';
import { EmptyState, ErrorState, SkeletonList, useApi, useAsync, useConsole, useServerEvents } from '@qodalis/console-kit';
import { errorStatus, getMyWork, markMentionsRead } from './api';
import { useTasks } from './context';
import { useI18n, type MessageKey, type Translate } from './i18n';
import { FLOW_TASK_EVENTS, kindsOf, unavailableNames, internalRef, type Section } from './myWorkModel';
import { DueText, PriorityBadge } from './parts';
import { consoleHref } from './taskView';
import { BUTTON } from './ui';
import type { MyWorkItem } from './types';

const PAGE = 20;

/** My work: what waits for the person, grouped by kind (assigned, mentioned, due, watching, and the kinds other plugins add). */
export default function MyWorkTab() {
  const { t } = useI18n();
  const api = useApi();
  const { openTask, version, go } = useTasks();
  const { notify } = useConsole();
  // How many pages of each kind are shown ("Load more" raises it)
  const [pages, setPages] = useState<Record<string, number>>({});
  // `false` once the server answered 404 to marking mentions read: the button goes away (older servers do not have the route)
  const [canMarkRead, setCanMarkRead] = useState(true);
  const answer = useAsync(async () => {
    const head = await getMyWork(api, { size: 1 });
    const sections: Section[] = await Promise.all(kindsOf(head.totals).map(async kind => {
      const items: MyWorkItem[] = [];
      for (let page = 1; page <= (pages[kind] ?? 1); page++) items.push(...(await getMyWork(api, { kind, page, size: PAGE })).items);
      return { kind, items, total: head.totals[kind], page: pages[kind] ?? 1 };
    }));
    return { sections, unavailable: unavailableNames(head.unavailable) };
  }, [api, pages, version]);
  useServerEvents('task:*', () => void answer.refresh(), 800);
  // The flows plugin's approvals: a flow task opens, is claimed or closes
  useServerEvents(FLOW_TASK_EVENTS, () => void answer.refresh(), 800);
  const sections = answer.data?.sections ?? null;
  const unavailable = answer.data?.unavailable ?? [];
  const error = answer.error;
  const load = (quiet: boolean) => (quiet ? answer.refresh() : answer.refetch());

  const showMore = (section: Section) => setPages(prev => ({ ...prev, [section.kind]: (prev[section.kind] ?? 1) + 1 }));

  const markRead = async () => {
    try {
      await markMentionsRead(api, 'all');
      notify(t('tasks.mywork.markedRead'), 'success');
      void load(true);
    } catch (e) {
      if (errorStatus(e) === 404 || errorStatus(e) === 405) setCanMarkRead(false);
      else notify(t('tasks.mywork.markFailed'), 'error');
    }
  };

  if (error && !sections) return <ErrorState title={t('tasks.mywork.loadFailed')} error={error} onRetry={() => void load(false)} />;
  if (!sections) return <SkeletonList items={4} label={t('tasks.loading')} />;

  const kindLabel = (kind: string) => {
    const key = `tasks.mywork.kind.${kind}` as MessageKey;
    const text = t(key);
    return text === key ? kind.charAt(0).toUpperCase() + kind.slice(1) : text;
  };

  return (
    <div className="space-y-5">
      {sections.length === 0 && (
        <EmptyState
          message={t('tasks.mywork.empty')}
          detail={t('tasks.mywork.emptyHint')}
          action={<button type="button" className={BUTTON} onClick={() => go('/board')}>{t('tasks.tab.board')}</button>}
        />
      )}
      {sections.map(section => (
        <section key={section.kind} aria-labelledby={`mywork-${section.kind}`} className="rounded-xl border border-border bg-surface">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
            <h2 id={`mywork-${section.kind}`} className="flex items-center gap-2 text-sm font-semibold text-heading">
              {kindLabel(section.kind)}
              <span className="rounded-full bg-control px-2 py-0.5 text-[11px] font-medium text-muted tabular-nums">{section.total}</span>
            </h2>
            {section.kind === 'mentioned' && canMarkRead && (
              <button type="button" className={BUTTON} onClick={() => void markRead()}>{t('tasks.mywork.markRead')}</button>
            )}
          </header>
          <ul className="divide-y divide-border">
            {section.items.map(item => <MyWorkRow key={`${item.kind}:${item.id}`} item={item} onOpen={openTask} />)}
          </ul>
          {section.items.length < section.total && (
            <div className="border-t border-border px-4 py-2">
              <button type="button" className={BUTTON} onClick={() => showMore(section)}>{t('tasks.loadMore')}</button>
            </div>
          )}
        </section>
      ))}
      {unavailable.length > 0 && (
        <p role="note" className="text-xs text-subtle">{t('tasks.mywork.unavailable', { sources: unavailable.join(', '), count: unavailable.length })}</p>
      )}
    </div>
  );
}

/** An approval's state in words (`open` waits, `claimed` is taken); the state of any other kind is a status name and stays as it is. */
function stateText(item: MyWorkItem, t: Translate): string {
  if (item.kind !== 'approval' || !item.state) return item.state ?? '';
  return item.state === 'open' ? t('tasks.mywork.state.open') : item.state === 'claimed' ? t('tasks.mywork.state.claimed') : item.state;
}

function MyWorkRow({ item, onOpen }: { item: MyWorkItem; onOpen: (ref: string) => void }) {
  const { t } = useI18n();
  const ref = internalRef(item.url);
  const body = (
    <>
      <span className="min-w-0 max-w-full flex-1">
        <span className="block truncate text-sm font-medium text-heading">{item.title}</span>
        <span className="block truncate text-xs text-muted">{item.subtitle}</span>
      </span>
      <span className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
        {item.state && <span className="rounded-full bg-control px-2 py-0.5 text-[11px] text-muted">{stateText(item, t)}</span>}
        {item.priority && <PriorityBadge priority={item.priority} />}
        <DueText task={{ dueAt: item.dueAt, completedAt: null }} />
      </span>
    </>
  );
  const rowClass = 'flex w-full flex-col items-start gap-1.5 px-4 sm:flex-row sm:items-center sm:gap-3 py-2.5 text-left hover:bg-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/50';
  return (
    <li>
      {ref ? (
        <button type="button" className={rowClass} onClick={() => onOpen(ref)}>{body}</button>
      ) : (
        <a href={consoleHref(item.url)} className={rowClass}>{body}</a>
      )}
    </li>
  );
}
