import { isNotFound, type StatsOff } from '../../../api/events';

/** What a stats route gave: the numbers, "numbers are off" (`enabled: false`), or "this server has no such route" (404). */
export type Served<T> = { kind: 'ok'; value: T } | { kind: 'off' } | { kind: 'unsupported' };

export async function serve<T extends { enabled: true }>(request: Promise<T | StatsOff>): Promise<Served<T>> {
  try {
    const answer = await request;
    return answer.enabled ? { kind: 'ok', value: answer as T } : { kind: 'off' };
  } catch (error) {
    if (isNotFound(error)) return { kind: 'unsupported' };
    throw error;
  }
}

export const valueOf = <T,>(served: Served<T> | null | undefined): T | null => (served && served.kind === 'ok' ? served.value : null);
