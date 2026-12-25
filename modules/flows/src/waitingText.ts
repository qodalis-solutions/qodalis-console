import type { WaitingFor } from './types';
import type { Translate } from './i18n';

/**
 * What a queued or waiting run waits for, in the Console's own words from the structured fields (kind, `until`, the step).
 * The server's English `detail` is used only for what the Console cannot know: a task's title and actors, an event's type and
 * match values, a child flow's name and status, a retry's error message. Returns the lines to show, in order.
 */
export function waitingLines(waiting: WaitingFor, t: Translate, formatDate: (iso: string) => string, nodeName: (id: string) => string = id => id): string[] {
  const detail = waiting.detail?.trim() || undefined;
  switch (waiting.kind) {
    case 'timer':
      return waiting.until ? [t('flows.waiting.s.timer', { when: formatDate(waiting.until) })] : [];
    case 'debugger':
      return waiting.nodeId ? [t('flows.waiting.s.debugger', { node: nodeName(waiting.nodeId) })] : [];
    case 'worker':
      return [t('flows.waiting.s.worker')];
    case 'queue': {
      const m = detail && /^(\d+) of (\d+) runs/.exec(detail);
      return [m ? t('flows.waiting.s.queue', { n: m[1], max: m[2] }) : t('flows.waiting.s.queueUnknown')];
    }
    case 'retry': {
      const lines: string[] = [];
      const m = detail && /^attempt (\d+) of (\d+):\s*([\s\S]*)$/i.exec(detail);
      if (m) lines.push(t('flows.waiting.s.retryAttempt', { n: m[1], max: m[2], error: m[3] }));
      else if (detail) lines.push(detail);
      if (waiting.until) lines.push(t('flows.waiting.s.retry', { when: formatDate(waiting.until) }));
      return lines;
    }
    default:
      // task, event, subflow: the server knows the title, the type and the child
      return detail ? [detail] : [];
  }
}
