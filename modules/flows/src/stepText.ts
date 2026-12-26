import type { JsonSchemaSubset } from '@qodalis/console-kit';
import en from './messages.en';
import { stepMessages } from './stepMessages';
import type { StepCatalogEntry } from './types';

/** The built-in step types: the server's catalog is English, the module has their texts in the Console's languages. */
export const BUILT_IN_STEPS = [
  'action.command', 'action.http', 'action.notify', 'action.publishEvent',
  'control.assert', 'control.end', 'control.fail', 'control.if', 'control.loop', 'control.set', 'control.subflow', 'control.switch', 'control.wait', 'control.waitForEvent',
  'action.log', 'cache.invalidate', 'human.task',
  'trigger.event', 'trigger.manual', 'trigger.schedule', 'trigger.webhook',
] as const;

type Translate = (key: never, vars?: Record<string, string | number>) => string;

/**
 * The entry with the title, description and settings labels and help texts of a built-in step in the current language
 * (keys `step.<type>`, `.description`, `.f.<field>`, `.h.<field>`); plugin and host steps, and fields the module has no
 * text for, keep what the server sent.
 */
const has = (key: string) => key.slice('flows.'.length) in en || key.slice('flows.'.length) in stepMessages.en;

export function localizeStep(entry: StepCatalogEntry, t: Translate): StepCatalogEntry {
  if (!(BUILT_IN_STEPS as readonly string[]).includes(entry.type)) return entry;
  const text = (key: string, fallback: string | undefined) => (has(key) ? t(key as never) : fallback);
  const schema = entry.configSchema as JsonSchemaSubset | undefined;
  // The texts of a member of an object setting are `<prefix>.f.<setting>.<member>`
  const localize = (props: Record<string, JsonSchemaSubset>, path: string): Record<string, JsonSchemaSubset> => Object.fromEntries(Object.entries(props).map(([name, prop]) => {
    const key = `${path}${name}`;
    return [name, {
      ...prop,
      title: text(`flows.step.${entry.type}.f.${key}`, prop.title),
      ...(has(`flows.step.${entry.type}.h.${key}`) || prop.description ? { description: text(`flows.step.${entry.type}.h.${key}`, prop.description) } : {}),
      ...(prop.properties ? { properties: localize(prop.properties, `${key}.`) } : {}),
    }];
  }));
  const properties = schema?.properties ? localize(schema.properties, '') : undefined;
  return {
    ...entry,
    title: text(`flows.step.${entry.type}`, entry.title) ?? entry.title,
    description: text(`flows.step.${entry.type}.description`, entry.description),
    ...(schema && properties ? { configSchema: { ...schema, properties } as StepCatalogEntry['configSchema'] } : {}),
  };
}

/** The setting of a block that is a choice from a plugin's list (spec 7d), by step type: the `format` the Console draws it with when the server's schema does not say. */
const BLOCK_FORMATS: Record<string, Record<string, string>> = {
  'control.subflow': { flow: 'flow' },
  'control.waitForEvent': { event: 'event-type' },
  'reports.generate': { report: 'report' },
  'databases.query': { connection: 'database-connection', sql: 'sql' },
  'docker.container': { container: 'docker-container' },
};

/** The entry with the `format` of the block's list and SQL settings filled in where the server's schema has none. */
export function withBlockFormats(entry: StepCatalogEntry): StepCatalogEntry {
  const wanted = BLOCK_FORMATS[entry.type];
  const schema = entry.configSchema as JsonSchemaSubset | undefined;
  if (!wanted || !schema?.properties) return entry;
  const properties = Object.fromEntries(Object.entries(schema.properties).map(([name, prop]) => [name, wanted[name] && prop.type === 'string' && !prop.format && !prop.enum ? { ...prop, format: wanted[name] } : prop]));
  return { ...entry, configSchema: { ...schema, properties } as StepCatalogEntry['configSchema'] };
}
