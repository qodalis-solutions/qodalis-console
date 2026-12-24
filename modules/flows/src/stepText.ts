import type { JsonSchemaSubset } from '@qodalis/console-kit';
import en from './messages.en';
import type { StepCatalogEntry } from './types';

/** The built-in step types: the server's catalog is English, the module has their texts in the Console's languages. */
export const BUILT_IN_STEPS = [
  'action.command', 'action.http', 'action.notify', 'action.publishEvent',
  'control.end', 'control.fail', 'control.if', 'control.set', 'control.switch', 'control.wait',
  'trigger.event', 'trigger.manual', 'trigger.schedule',
] as const;

type Translate = (key: never, vars?: Record<string, string | number>) => string;

/**
 * The entry with the title, description and settings labels and help texts of a built-in step in the current language
 * (keys `step.<type>`, `.description`, `.f.<field>`, `.h.<field>`); plugin and host steps, and fields the module has no
 * text for, keep what the server sent.
 */
const has = (key: string) => key.slice('flows.'.length) in en;

export function localizeStep(entry: StepCatalogEntry, t: Translate): StepCatalogEntry {
  if (!(BUILT_IN_STEPS as readonly string[]).includes(entry.type)) return entry;
  const text = (key: string, fallback: string | undefined) => (has(key) ? t(key as never) : fallback);
  const schema = entry.configSchema as JsonSchemaSubset | undefined;
  const properties = schema?.properties
    ? Object.fromEntries(Object.entries(schema.properties).map(([name, prop]) => [name, {
        ...prop,
        title: text(`flows.step.${entry.type}.f.${name}`, prop.title),
        ...(has(`flows.step.${entry.type}.h.${name}`) || prop.description ? { description: text(`flows.step.${entry.type}.h.${name}`, prop.description) } : {}),
      }]))
    : undefined;
  return {
    ...entry,
    title: text(`flows.step.${entry.type}`, entry.title) ?? entry.title,
    description: text(`flows.step.${entry.type}.description`, entry.description),
    ...(schema && properties ? { configSchema: { ...schema, properties } as StepCatalogEntry['configSchema'] } : {}),
  };
}
