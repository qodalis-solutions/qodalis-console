import { useState } from 'react';
import { EmptyState, ErrorState, useApi, useAsync } from '@qodalis/console-kit';
import { describeActivity } from './activityText';
import { isFlowPerson, personText } from './flowActor';
import { PersonName } from './parts';
import { listActivity } from './api';
import { useI18n } from './i18n';
import { BUTTON } from './ui';
import type { Activity } from './types';

const SIZE = 30;

/** One line per change of a task: who, what, when (newest first). */
export default function History({ taskRef, version }: { taskRef: string; version: number }) {
  const { t, formatRelative, formatDate } = useI18n();
  const api = useApi();
  const [pages, setPages] = useState(1);
  const list = useAsync(async () => {
    const items: Activity[] = [];
    let total = 0;
    for (let page = 1; page <= pages; page++) {
      const answer = await listActivity(api, taskRef, { page, size: SIZE });
      items.push(...answer.items);
      total = answer.total;
      if (items.length >= total) break;
    }
    return { items, total };
  }, [api, taskRef, pages, version]);
  const items = list.data?.items ?? null;
  const total = list.data?.total ?? 0;

  if (list.error && !items) return <ErrorState title={t('tasks.history.loadFailed')} error={list.error} onRetry={list.refetch} />;
  if (!items) return <p className="text-sm text-subtle">{t('tasks.loading')}</p>;
  if (items.length === 0) return <EmptyState message={t('tasks.history.empty')} />;
  return (
    <div className="space-y-3">
      <ol className="space-y-2">
        {items.map(a => (
          <li key={a.id} className="flex items-baseline gap-3 text-sm">
            <span aria-hidden className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-subtle" />
            <span className="min-w-0 flex-1 break-words text-text"><ActivityText entry={a} text={describeActivity(a, t, formatDate)} /></span>
            <time dateTime={a.at} title={formatDate(a.at, { dateStyle: 'medium', timeStyle: 'short' })} className="shrink-0 text-xs text-subtle">{formatRelative(a.at)}</time>
          </li>
        ))}
      </ol>
      {items.length < total && <button type="button" className={BUTTON} onClick={() => setPages(p => p + 1)}>{t('tasks.loadMore')}</button>}
    </div>
  );
}

/** The line of the history; a flow that acted is its name with the flow icon and a link, wherever the sentence puts it. */
function ActivityText({ entry, text }: { entry: Activity; text: string }) {
  const { t } = useI18n();
  if (!isFlowPerson(entry.actor)) return <>{text}</>;
  const label = personText(entry.actor, t);
  const at = text.indexOf(label);
  if (at === -1) return <>{text}</>;
  return <>{text.slice(0, at)}<PersonName person={entry.actor} />{text.slice(at + label.length)}</>;
}
