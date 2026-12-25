import type { WaitingFor } from './types';
import type { Translate } from './i18n';
import { actorLines } from './tasks/taskParts';

const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

/**
 * What a queued or waiting run waits for, in the Console's own words from `waitingFor.data` and its other structured fields
 * (flows spec 23.1). The server's English `detail` is shown only when `data` is absent (a server from before it). Returns the
 * lines to show, in order.
 */
export function waitingLines(waiting: WaitingFor, t: Translate, formatDate: (iso: string) => string, nodeName: (id: string) => string = id => id): string[] {
  const d = waiting.data;
  const fallback = () => (waiting.detail?.trim() ? [waiting.detail.trim()] : []);
  switch (waiting.kind) {
    case 'timer':
      return waiting.until ? [t('flows.waiting.s.timer', { when: formatDate(waiting.until) })] : [];
    case 'worker':
      return [t('flows.waiting.s.worker')];
    case 'debugger': {
      const step = d?.step ?? (waiting.nodeId ? nodeName(waiting.nodeId) : undefined);
      return step ? [t('flows.waiting.s.debugger', { node: step })] : fallback();
    }
    case 'queue':
      return d && d.active !== undefined && d.max !== undefined ? [t('flows.waiting.s.queue', { n: d.active, max: d.max })] : waiting.detail ? fallback() : [t('flows.waiting.s.queueUnknown')];
    case 'retry': {
      if (!d) return fallback();
      return [
        ...(d.attempt !== undefined ? [t('flows.waiting.s.retryAttempt', { n: d.attempt, max: d.maxAttempts ?? '?', error: d.error ?? '' })] : []),
        ...(waiting.until ? [t('flows.waiting.s.retry', { when: formatDate(waiting.until) })] : []),
      ];
    }
    case 'task': {
      if (!d) return fallback();
      const actors = actorLines(d.actors, t);
      return [...(d.title ? [d.title] : []), actors ? t('flows.runDetail.task.actors', { actors: actors.join('; ') }) : t('flows.tasks.view.anyone')];
    }
    case 'event': {
      if (!d) return fallback();
      const match = d.match && Object.keys(d.match).length > 0 ? Object.entries(d.match).map(([k, val]) => `${k} = ${show(val)}`).join('; ') : null;
      return [...(d.type ? [d.type] : []), ...(match ? [t('flows.waiting.s.matching', { match })] : [])];
    }
    case 'subflow': {
      if (!d) return fallback();
      return d.flow ? [d.status ? `${d.flow} · ${t(`flows.run.status.${d.status}` as never)}` : d.flow] : [];
    }
    default:
      return fallback();
  }
}
