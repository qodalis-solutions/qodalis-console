import { errorParts, MAX_DELAY_SECONDS, type DeadBatch, type PublishDelay } from '../../../api/events';

type Translate = (key: never, params?: Record<string, string | number>) => string;

/** The server's refusal in words: the ones the Console knows in the person's language, any other as the server wrote it. */
export function refusalText(err: unknown, t: (key: string, params?: Record<string, string | number>) => string): string {
  const { code, text } = errorParts(err);
  if (code === 'delay_needs_database') return t('eventsQueues.refusedDatabase');
  if (code === 'too_many_scheduled') return t('eventsQueues.refusedTooMany');
  return text;
}

export type DelayUnit = 'seconds' | 'minutes' | 'hours';
export type DelayMode = 'now' | 'after' | 'at';
export const UNIT_SECONDS: Record<DelayUnit, number> = { seconds: 1, minutes: 60, hours: 3600 };

export interface DelayInput { mode: DelayMode; amount: string; unit: DelayUnit; at: string }
export const NO_DELAY: DelayInput = { mode: 'now', amount: '', unit: 'minutes', at: '' };

export interface DelayResult {
  /** What to send (none for "now"). */
  delay?: PublishDelay;
  /** The moment of delivery, for the preview. */
  when?: Date;
  /** The message key of what is wrong. */
  error?: 'delayInvalid' | 'delayTooLong' | 'delayPast' | 'delayAtInvalid';
}

/**
 * The "Deliver later" field: a delay (a positive amount in seconds, minutes or hours) or a date and time (`datetime-local`, the
 * person's zone, sent with the zone as an ISO instant); at most 7 days ahead. "Now" sends nothing.
 */
export function readDelay(input: DelayInput, now = Date.now()): DelayResult {
  if (input.mode === 'now') return {};
  if (input.mode === 'after') {
    const amount = Number(input.amount);
    if (input.amount.trim() === '' || !Number.isFinite(amount) || amount <= 0) return { error: 'delayInvalid' };
    const seconds = amount * UNIT_SECONDS[input.unit];
    if (seconds > MAX_DELAY_SECONDS) return { error: 'delayTooLong' };
    return { delay: { delaySeconds: seconds }, when: new Date(now + seconds * 1000) };
  }
  const at = new Date(input.at);
  if (input.at === '' || Number.isNaN(at.getTime())) return { error: 'delayAtInvalid' };
  if (at.getTime() <= now) return { error: 'delayPast' };
  if (at.getTime() - now > MAX_DELAY_SECONDS * 1000) return { error: 'delayTooLong' };
  return { delay: { notBefore: at.toISOString() }, when: at };
}

export type { Translate };

/**
 * Replay all / Discard all of one group: the server does a batch at a time, so ask again while it says `more`, until `stopped()` says so.
 * The run's `before` (the time the first answer gives) goes back on every repeat, so the repeats only handle the dead letters that existed
 * when it began. `onProgress` gets the total so far after each call; an error ends the run (it propagates; the caller shows it, and `onProgress`
 * has already told what was done so far). Resolves with the total and whether the run ended early (stopped, with more left).
 */
export async function runDeadBatches(
  send: (before?: string) => Promise<DeadBatch>,
  { stopped, onProgress }: { stopped: () => boolean; onProgress: (total: number) => void },
): Promise<{ total: number; more: boolean }> {
  let total = 0;
  let calls = 0;
  let before: string | undefined;
  let more: boolean;
  onProgress(0);
  do {
    const batch = await send(before);
    if (calls++ === 0) before = batch.before;
    total += batch.count;
    more = batch.more && batch.count > 0;
    onProgress(total);
  } while (more && !stopped());
  return { total, more };
}
