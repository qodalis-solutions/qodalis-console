import { detectSqlDialect, type SqlDialectName } from '@qodalis/console-kit';
import { parameterStyleOf, type ParameterStyle } from './parameters';
import type { DataExplorerCapabilities, DataExplorerKind, DataExplorerSource, DataExplorerTerms } from './api';

type SourceLike = Pick<DataExplorerSource, 'language'> & Partial<Pick<DataExplorerSource, 'kind' | 'terms' | 'capabilities'>>;

/** What an older server (one that sends no `capabilities`) is taken to offer: today's query and legacy schema only. */
export const NO_CAPABILITIES: DataExplorerCapabilities = {
  objects: false,
  describe: false,
  browse: false,
  browseSort: false,
  count: false,
  explain: false,
  cancel: 'request',
  multipleResults: false,
  parameters: false,
  export: false,
  savedQueries: false,
  manageSavedQueries: false,
};

/** The source's capabilities, or none (cancel by request only) for a source of an older server. */
export function capabilitiesOf(source: SourceLike | undefined): DataExplorerCapabilities {
  return source?.capabilities ?? NO_CAPABILITIES;
}

/** The source's kind, or the one its language implies. */
export function kindOf(source: SourceLike): DataExplorerKind {
  if (source.kind) return source.kind;
  switch (source.language) {
    case 'sql': return 'relational';
    case 'json': return 'document';
    case 'redis': return 'keyvalue';
    case 'elasticsearch': return 'search';
    default: return 'other';
  }
}

/** What the tree calls things, or the words the source's language implies. */
export function termsOf(source: SourceLike): DataExplorerTerms {
  if (source.terms) return source.terms;
  switch (source.language) {
    case 'sql': return { object: 'table', field: 'column' };
    case 'json': return { object: 'collection', field: 'field' };
    case 'redis': return { object: 'key', field: 'field' };
    case 'elasticsearch': return { object: 'index', field: 'field' };
    default: return { object: 'object', field: 'field' };
  }
}

/** The editor language for the source's query language. */
export function editorLanguageOf(source: Pick<DataExplorerSource, 'language'>): 'sql' | 'mongo' | 'redis' | 'http' | 'text' {
  switch (source.language) {
    case 'sql': return 'sql';
    case 'json': return 'mongo';
    case 'redis': return 'redis';
    case 'elasticsearch': return 'http';
    default: return 'text';
  }
}

/** The SQL dialect the scanner reads a source's text with (`standard`, the loosest rules, for a source that is not SQL). */
export function sqlDialectFor(source: Pick<DataExplorerSource, 'language' | 'name'> & Partial<Pick<DataExplorerSource, 'description' | 'dialect' | 'templates'>>): SqlDialectName {
  return source.language.toLowerCase() === 'sql' ? detectSqlDialect(source) : 'standard';
}

/** How the server binds this source's `@name` parameters (so which text is a parameter): by the SQL dialect, `generic` for other languages. */
export function parameterStyleFor(source: Pick<DataExplorerSource, 'language' | 'name'> & Partial<Pick<DataExplorerSource, 'description' | 'dialect' | 'templates'>>): ParameterStyle {
  return source.language.toLowerCase() === 'sql' ? parameterStyleOf(detectSqlDialect(source)) : 'generic';
}

/** Whether the source has a parameters panel: when its capabilities say so, and on an older server for SQL. */
export function hasParameters(source: Pick<DataExplorerSource, 'language' | 'capabilities'>): boolean {
  return source.capabilities ? source.capabilities.parameters : source.language.toLowerCase() === 'sql';
}

/** Whether the source can list the relations between its objects (the Diagram tab): only when its capabilities say so. */
export function hasRelations(source: Pick<DataExplorerSource, 'capabilities'> | undefined): boolean {
  return source?.capabilities?.relations === true;
}

/** Whether the source can report the connection's permissions (the Access tab): only when its capabilities say so. */
export function hasAccess(source: Pick<DataExplorerSource, 'capabilities'> | undefined): boolean {
  return source?.capabilities?.access === true;
}
