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
/** A read-only view of the flow a step form is in (the Flows builder gives it; other forms have none). */
export interface SchemaFlowContext {
  /** The step being edited. */
  nodeId: string;
  /** The trigger node's type and settings. */
  trigger?: { type: string; config: Record<string, unknown> };
  /** Every node of the flow, trigger included: its id, type and settings. */
  nodes: ReadonlyArray<{ id: string; type: string; config: Record<string, unknown> }>;
}

export type SchemaChoiceLoader = (query: {
  q: string;
  api: ExtensionApi;
  /** The flow around the step, when the form is a step of one. */
  flow?: SchemaFlowContext;
  /** What the person picked in the field's chooser (see `SchemaChoiceOptions.chooser`), when it is shown. */
  chosen?: string;
  /** The form's settings as they are now (a status list that depends on the chosen project reads it from here). */
  values: Record<string, unknown>;
}) => Promise<readonly SchemaChoice[]>;

/** What a format may ask besides its loader. */
export interface SchemaChoiceOptions {
  /** A text that changes when the choices change with the other settings (`values => values.project`): the field loads again then. */
  depends?: (values: Record<string, unknown>, flow?: SchemaFlowContext, chosen?: string) => string;
  /**
   * While the context the list needs is unknown (`needed`), the field shows a small chooser above it, a list of another
   * registered format (`format`) under `label(locale)`; the pick is passed to the loader as `chosen` and is not saved in the settings.
   */
  chooser?: { format: string; label: (locale: string) => string; needed: (values: Record<string, unknown>, flow?: SchemaFlowContext) => boolean };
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
