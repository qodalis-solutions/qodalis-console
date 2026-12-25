import { errorParts, MAX_DELAY_SECONDS, type PublishDelay } from '../../../api/events';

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
