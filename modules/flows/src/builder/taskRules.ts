/**
 * The settings of the tasks plugin's steps that depend on each other. The server's schema cannot say it, so the builder
 * does: the form keeps them consistent as you type, and the problems keep Save off like any invalid setting.
 */
type Config = Record<string, unknown>;

/** Settings of which only one may be given, by step type. */
const EXCLUSIVE: Record<string, readonly [string, string]> = {
  'trigger.task': ['toStatus', 'toCategory'],
  'tasks.wait': ['status', 'category'],
};

export const exclusivePair = (type: string): readonly [string, string] | undefined => EXCLUSIVE[type];

const filled = (v: unknown) => v !== undefined && v !== null && v !== '';
const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

/** The new settings with the other member of an exclusive pair taken out when this change filled one of them. */
export function reconcileConfig(type: string, prev: Config, next: Config): Config {
  const pair = EXCLUSIVE[type];
  if (!pair) return next;
  const [a, b] = pair;
  const out = { ...next };
  if (filled(next[a]) && filled(next[b])) {
    // The one that was just filled wins; with both changed or neither, nothing is cleared
    const aNew = changed(prev[a], next[a]);
    const bNew = changed(prev[b], next[b]);
    if (aNew && !bNew) delete out[b];
    else if (bNew && !aNew) delete out[a];
  }
  return out;
}

const isTemplate = (v: unknown) => typeof v === 'string' && v.includes('{{');

/** Problems of a step's settings that the schema cannot show, by setting: the message key. Templates are not judged. */
export function taskConfigProblems(type: string, config: Config): Record<string, 'builder.tasks.onlyMoved' | 'builder.tasks.notBoth'> {
  const out: Record<string, 'builder.tasks.onlyMoved' | 'builder.tasks.notBoth'> = {};
  const pair = EXCLUSIVE[type];
  if (pair && filled(config[pair[0]]) && filled(config[pair[1]])) out[pair[1]] = 'builder.tasks.notBoth';
  if (type === 'trigger.task' && Array.isArray(config.on) && !config.on.includes('moved')) {
    for (const key of ['toStatus', 'toCategory']) if (filled(config[key]) && !isTemplate(config[key]) && !out[key]) out[key] = 'builder.tasks.onlyMoved';
  }
  return out;
}
