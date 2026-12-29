/**
 * The Console's stored preferences from before 3.1.0, when its browser keys were named `qcli…`. At the first load of
 * 3.1.0 each is copied once to its new name and the old one is removed, so a person keeps their language, theme, panel
 * state, filters and chosen project. This is the only place the old key names remain.
 *
 * Not copied: the session (`qcli_admin_token`: people sign in again) and the sign-in handoff marker
 * (`qcli-console-signing-in`, a short-lived nonce); both old keys are only removed.
 */

/** Preference keys, old name → new name. */
export const PREFERENCE_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['qcli_admin_locale', 'qd_admin_locale'],
  ['qcli_admin_theme', 'qd_admin_theme'],
  ['qcli_admin_cli_panel_state', 'qd_admin_cli_panel_state'],
  ['qcli_admin_restart_dismissed', 'qd_admin_restart_dismissed'],
  ['qcli_admin_jobs_filters_open', 'qd_admin_jobs_filters_open'],
  ['qcli_events_live_patterns', 'qd_events_live_patterns'],
  ['qcli_portal_theme', 'qd_portal_theme'],
  ['qcli-tasks-project', 'qd-tasks-project'],
  ['qcli.weather.recent', 'qd.weather.recent'],
  ['qcli.events.refresh', 'qd.events.refresh'],
];

/** Preference keys with a suffix (one per user or per flow), old prefix → new prefix. */
export const PREFERENCE_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ['qcli.reports.pins.', 'qd.reports.pins.'],
  ['qcli.flows.breakpoints.', 'qd.flows.breakpoints.'],
];

/** Old keys that are dropped without a copy. */
const DROPPED_LOCAL_KEYS = ['qcli_admin_token'];
const DROPPED_SESSION_KEYS = ['qcli-console-signing-in'];

function move(storage: Storage, from: string, to: string): void {
  const value = storage.getItem(from);
  if (value === null) return;
  // A value already stored under the new name wins (it was written by 3.1.0)
  if (storage.getItem(to) === null) storage.setItem(to, value);
  storage.removeItem(from);
}

/** Copies the old preference keys to the new names once; never throws (storage may be blocked or full). */
export function copyStoredPreferences(local?: Storage, session?: Storage): void {
  try {
    const storage = local ?? localStorage;
    for (const [from, to] of PREFERENCE_KEYS) move(storage, from, to);
    const names: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (name) names.push(name);
    }
    for (const name of names) {
      const prefix = PREFERENCE_PREFIXES.find(([old]) => name.startsWith(old));
      if (prefix) move(storage, name, prefix[1] + name.slice(prefix[0].length));
    }
    for (const key of DROPPED_LOCAL_KEYS) storage.removeItem(key);
  } catch {
    /* storage unavailable: nothing to carry over */
  }
  try {
    const storage = session ?? sessionStorage;
    for (const key of DROPPED_SESSION_KEYS) storage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}
