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
export type SchemaChoiceLoader = (query: {
  q: string;
  api: ExtensionApi;
  /** The form's settings as they are now (a status list that depends on the chosen project reads it from here). */
  values: Record<string, unknown>;
}) => Promise<readonly SchemaChoice[]>;

/** What a format may ask besides its loader. */
export interface SchemaChoiceOptions {
  /** A text that changes when the choices change with the other settings (`values => values.project`): the field loads again then. */
  depends?: (values: Record<string, unknown>) => string;
  /** The field says quietly that the list could not be loaded when it falls back to plain text. */
  note?: boolean;
}

const loaders = new Map<string, SchemaChoiceLoader>();
const loaderOptions = new Map<string, SchemaChoiceOptions>();

/**
 * Offers a searchable list for the settings whose schema has `format: <format>` (a text setting; a person can still
 * type another value, an expression for one). The kit knows no format of the server's plugins: the page that shows
 * the form registers the loaders it can serve, e.g. the flows page registers `job` for its jobs. Returns a function
 * that takes the loader away again.
 */
export function registerSchemaChoices(format: string, loader: SchemaChoiceLoader, options: SchemaChoiceOptions = {}): () => void {
  loaders.set(format, loader);
  loaderOptions.set(format, options);
  return () => { if (loaders.get(format) === loader) { loaders.delete(format); loaderOptions.delete(format); } };
}

export const schemaChoiceOptions = (format: string | undefined): SchemaChoiceOptions => (format === undefined ? {} : loaderOptions.get(format) ?? {});

export const schemaChoicesFor = (format: string | undefined): SchemaChoiceLoader | undefined => (format === undefined ? undefined : loaders.get(format));
