import type { ConfigEntry, ConfigValue, PluginSetupStepId, PluginSetupView } from '../../../types';
import { isMissing, visibleEntries, type Edit, type ValueProblem } from '../../config/configValue';
import { settingsChanges } from '../pluginSettings';

/** One page of the wizard: a step of the server's plan with the entries that show now, or the overview of a plan without steps. */
export interface SetupPage {
  id: PluginSetupStepId | 'overview';
  keys: string[];
  /** The step's settings that are visible now (`visibleWhen` judged against the current answers). */
  entries: ConfigEntry[];
}

export const definedEdits = (values: Record<string, Edit | undefined>): Record<string, Edit> =>
  Object.fromEntries(Object.entries(values).filter((e): e is [string, Edit] => e[1] !== undefined));

/**
 * The pages to show: the plan's steps in order, each with its visible settings. A step whose settings are all hidden is
 * skipped, and so is a permissions step without permissions; a plan left with nothing is one overview page, so the
 * wizard can still be finished.
 */
export function setupPages(view: PluginSetupView, edits: Readonly<Record<string, Edit>>): SetupPage[] {
  const byKey = new Map(view.entries.map(e => [e.key, e]));
  const visible = new Set(visibleEntries(view.entries, edits).map(e => e.key));
  const pages = view.steps
    .map((step): SetupPage => ({
      id: step.id,
      keys: step.keys,
      entries: step.keys.filter(key => visible.has(key)).map(key => byKey.get(key)).filter((e): e is ConfigEntry => !!e),
    }))
    .filter(page => (page.id === 'permissions' ? (view.permissions?.length ?? 0) > 0 : page.entries.length > 0));
  return pages.length > 0 ? pages : [{ id: 'overview', keys: [], entries: [] }];
}

/** A required setting that has no value yet, whatever its type: a required connection must be picked (`none` when optional). */
export const missingOnPage = (page: SetupPage, edits: Readonly<Record<string, Edit>>): string[] =>
  page.entries.filter(e => isMissing(e, edits[e.key])).map(e => e.key);

/**
 * The answers the wizard starts with: a required connection with no value starts as the connection the server resolves
 * for it (its default), so Next sends it as an explicit answer the person can change. Nothing resolves: it starts empty.
 */
export function initialEdits(entries: readonly ConfigEntry[]): Record<string, Edit | undefined> {
  return Object.fromEntries(entries.map(e => {
    const empty = e.value === null || e.value === undefined || e.value === '';
    const name = e.resolved?.name;
    return [e.key, e.type === 'connection' && e.required === true && empty && name ? { kind: 'set', draft: name } as Edit : undefined];
  }));
}

/**
 * What a page sends and what keeps it from being sent: the changed settings of its visible entries (a secret left
 * empty is not sent) and the problems the Config page's validators find in them.
 */
export function pageChanges(view: PluginSetupView, page: SetupPage, edits: Readonly<Record<string, Edit>>): {
  changes: Record<string, ConfigValue | { secretRef: string }>;
  problems: Record<string, ValueProblem>;
} {
  const all = settingsChanges(view.entries, edits);
  const own = new Set(page.entries.map(e => e.key));
  const changes: Record<string, ConfigValue | { secretRef: string }> = {};
  const problems: Record<string, ValueProblem> = {};
  for (const [key, value] of Object.entries(all.changes)) {
    const entry = view.entries.find(e => e.key === key);
    const emptySecret = value === '' && (entry?.type === 'secret' || entry?.sensitive);
    if (own.has(key) && !emptySecret) changes[key] = value;
  }
  for (const [key, problem] of Object.entries(all.problems)) if (own.has(key)) problems[key] = problem;
  return { changes, problems };
}
