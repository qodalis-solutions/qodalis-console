/**
 * The shared SQL editor (the data explorer and the reports builder use it): `CodeEditor` with the language `sql`. The
 * kit exports it lazily (`SqlEditor`, see LazySqlEditor) so CodeMirror stays out of the main bundle.
 */
import CodeEditor from '../code/CodeEditor';
import type { SqlDialectName, SqlNamespace } from './sqlDialect';

export interface SqlEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** Ctrl+Enter / ⌘+Enter. */
  onRun: () => void;
  dialect: SqlDialectName;
  /** Tables and columns for completion ({@link toCompletionSchema}). */
  schema?: Record<string, SqlNamespace>;
  placeholder?: string;
  ariaLabel: string;
  /** Query parameter names offered as `@name` completions (a report's parameters). */
  parameters?: string[];
}

export default function SqlEditor({ value, onChange, onRun, dialect, schema, placeholder, ariaLabel, parameters }: SqlEditorProps) {
  return (
    <CodeEditor
      language="sql" value={value} onChange={onChange} onRun={onRun} dialect={dialect} sqlSchema={schema}
      parameters={parameters} undoableValue placeholder={placeholder} label={ariaLabel} minHeight="9rem" className="qcli-sql-editor"
    />
  );
}
