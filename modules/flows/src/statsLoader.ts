/** Seconds between two asks when nothing happens (spec 25.2), and the least between two asks caused by events. */
export const POLL_MS = 30_000;
export const MIN_GAP_MS = 10_000;
/** The longest wait after failures. */
export const MAX_BACKOFF_MS = 120_000;

/** The wait before the next ask: `baseMs` doubled for every ask in a row that failed, up to two minutes (never below `baseMs`). */
export const backoff = (baseMs: number, failures: number): number => Math.min(baseMs * 2 ** Math.min(failures, 20), Math.max(MAX_BACKOFF_MS, baseMs));

export interface StatsLoader {
  /** Something changed (a `flow:*` event): ask soon, but not within `minGapMs` of the last ask. */
  poke: () => void;
  stop: () => void;
}

/**
 * Asks `load` (resolving to false when it failed) every `pollMs` after the last answer, and on `poke` (at most once per
 * `minGapMs`). Never two asks at once (a poke during an ask is kept for after it), waits longer after failures, pauses
 * in a hidden tab and asks at once when the tab is visible again if an ask is due.
 */
export function startStatsLoader(load: () => Promise<boolean>, { pollMs = POLL_MS, minGapMs = MIN_GAP_MS }: { pollMs?: number; minGapMs?: number } = {}): StatsLoader {
  let stopped = false;
  let inFlight = false;
  let failures = 0;
  let lastStart = Date.now(); // the page loaded the numbers itself just before
  let due = false;
  let poked = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pokeTimer: ReturnType<typeof setTimeout> | undefined;
  const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

  const schedule = () => {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(() => { due = true; void run(); }, backoff(pollMs, failures));
  };
  const run = async () => {
    if (stopped) return;
    if (hidden()) return; // `due` / `poked` stay set: the tab asks when it is visible again
    if (inFlight) { poked = poked || due; return; }
    due = false;
    poked = false;
    inFlight = true;
    lastStart = Date.now();
    try {
      failures = (await load()) === false ? failures + 1 : 0;
    } catch {
      failures += 1;
    } finally {
      inFlight = false;
    }
    if (stopped) return;
    schedule();
    if (poked) {
      poked = false;
      poke();
    }
  };
  function poke() {
    // After an error the regular timer decides (`backoff`): an event never brings the next ask forward
    if (stopped || (failures > 0 && !inFlight)) return;
    poked = true;
    if (inFlight || pokeTimer !== undefined) return;
    const wait = Math.max(0, lastStart + minGapMs - Date.now());
    pokeTimer = setTimeout(() => { pokeTimer = undefined; if (poked) void run(); }, wait);
  }
  const onVisible = () => {
    if (stopped || hidden()) return;
    if (due || poked) void run();
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
  schedule();
  return {
    poke,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(pokeTimer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
