import { useMemo, type Ref } from 'react';
import { CodeEditor, detectSqlDialect, toCompletionSchema, useIsPhone, type CodeEditorCompletion, type CodeEditorHandle, type ParameterMarks, type SqlDialectName } from '@qodalis/console-kit';
import type { DataExplorerSchema, DataExplorerSource } from '../api';
import { editorLanguageOf, hasParameters } from '../capabilities';
import { useI18n } from '../i18n';

export interface QueryEditorProps {
  /** The tab the editor belongs to. The editor is rebuilt when another tab is shown (the page keys the tab by its id), so the undo history lasts as long as the tab is shown, not across switches. */
  tabId: string;
  source: DataExplorerSource;
  value: string;
  onChange: (text: string) => void;
  /** The source's whole schema for SQL completion (null while it loads, or when the source has none). */
  schema: DataExplorerSchema | null;
  /** The parameter names offered as `@name` (SQL). */
  parameters: string[];
  /** Highlights the parameters in the text and shows their values on hover. */
  parameterMarks?: ParameterMarks;
  /** Words for the other languages (`completionsFor`). */
  completions: readonly CodeEditorCompletion[];
  /** Gives the page the cursor, Format and insertion at the cursor. */
  handle: Ref<CodeEditorHandle>;
  /** Ctrl/Cmd+Enter. */
  onRun: () => void;
  /** Ctrl/Cmd+Shift+Enter. */
  onRunStatement: () => void;
  onSelection: (text: string) => void;
}

/** The code editor for the source's query language: highlighting and completion of that language, the run keys, one document per tab. */
export default function QueryEditor({ tabId, source, value, onChange, schema, parameters, parameterMarks, completions, handle, onRun, onRunStatement, onSelection }: QueryEditorProps) {
  const { t } = useI18n();
  const phone = useIsPhone();
  const language = editorLanguageOf(source);
  const dialect: SqlDialectName = language === 'sql' ? detectSqlDialect(source) : 'standard';
  const sqlSchema = useMemo(() => toCompletionSchema(schema, dialect), [schema, dialect]);
  return (
    <CodeEditor
      language={language}
      documentKey={tabId}
      // On a phone the editor is a block of its own (nothing gives its parent a height)
      {...(phone ? { minHeight: '12rem' } : { fill: true })}
      value={value}
      onChange={onChange}
      label={t('dataExplorer.query')}
      placeholder={t(hasParameters(source) ? 'dataExplorer.queryPlaceholderParameters' : 'dataExplorer.queryPlaceholder', { language: source.language })}
      onRun={onRun}
      onRunStatement={onRunStatement}
      selection={onSelection}
      parameterMarks={parameterMarks}
      insertRef={handle}
      {...(language === 'sql' ? { dialect, sqlSchema, parameters } : { completions })}
    />
  );
}
