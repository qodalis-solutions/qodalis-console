import type { ExtensionApi } from '../../extension/defineExtension';

/** One choice a page offers for a text setting. */
export interface SchemaChoice {
  /** What the setting holds. */
  value: string;
  /** What the list shows. */
  label: string;
  /** A second line under the label (the id, for a label that is a title); searched as well. */
  description?: string;
}

/** Loads the choices for a typed text (`''`: the first ones). Throws when the choices are not available; the field is then plain text. */
export type SchemaChoiceLoader = (query: { q: string; api: ExtensionApi }) => Promise<readonly SchemaChoice[]>;

const loaders = new Map<string, SchemaChoiceLoader>();

/**
 * Offers a searchable list for the settings whose schema has `format: <format>` (a text setting; a person can still
 * type another value, an expression for one). The kit knows no format of the server's plugins: the page that shows
 * the form registers the loaders it can serve, e.g. the flows page registers `job` for its jobs. Returns a function
 * that takes the loader away again.
 */
export function registerSchemaChoices(format: string, loader: SchemaChoiceLoader): () => void {
  loaders.set(format, loader);
  return () => { if (loaders.get(format) === loader) loaders.delete(format); };
}

export const schemaChoicesFor = (format: string | undefined): SchemaChoiceLoader | undefined => (format === undefined ? undefined : loaders.get(format));
