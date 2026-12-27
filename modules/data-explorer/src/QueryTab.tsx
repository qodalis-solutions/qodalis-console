import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useConsole, useKitText, type CodeEditorHandle, type ParameterMarks } from '@qodalis/console-kit';
import type { DataExplorerSchema, DataExplorerSource } from './api';
import { editorLanguageOf, hasParameters, parameterStyleFor, sqlDialectFor } from './capabilities';
import { completionsFor, type CompletionContext } from './editor/completions';
import { formatQueryResult } from './editor/format';
import { ParametersPanel } from './editor/ParametersPanel';
import { PreviewView, RawView } from './editor/ParametersViews';
import { rawBlockText } from './editor/rawMessages';
import { useRawParameters } from './editor/useRawParameters';
import { useContainerSize } from './editor/useContainerSize';
import QueryBar from './editor/QueryBar';
import QueryEditor from './editor/QueryEditor';
import { statementAt } from './editor/statements';
import { useI18n } from './i18n';
import {
  buildRunRequest, hasContent, isMissing, renameRow, loadPanelOpen, markParametersHintSeen, parametersHintSeen, loadPanelView, loadParameters, missingParameterNames, parameterProblems, parameterScope, parameterSummaryValue, patchRow, placeholderRanges, queryParameters, rowOf, savePanelOpen, savePanelView,
  withRestoredNames, type PanelView, type ParameterRow, type QueryParameter,
} from './parameters';
import type { RunSpec, TabRunState } from './run/useRun';
import type { Tab } from './state/tabs';

/** From this width of the query pane the parameters sit in a column beside the editor. */
const WIDE_PANE = 840;

/** An example of a parameter in the source's own language (code, not translated). */
function exampleFor(language: ReturnType<typeof editorLanguageOf>): string {
  switch (language) {
    case 'sql': return 'WHERE id = @id';
    case 'mongo': return 'db.orders.find({ status: @status })';
    case 'http': return 'GET /orders/_search?q=@text';
    default: return 'WHERE id = @id';
  }
}

/** What the page's keyboard shortcuts ask of the open query tab: the same decisions (selection, statement under the cursor) as its own buttons. */
export interface QueryTabActions {
  /** Run: the selection when there is one, else everything. */
  run: () => void;
  /** Run the statement under the cursor. */
  runStatement: () => void;
  /** Explain the selection, else the statement under the cursor. */
  explain: () => void;
  /** Format the text (SQL: not when a string or comment is open: the person is told). */
  format: () => void;
  /** Show or hide the parameters panel (a source with parameters). */
  toggleParameters?: () => void;
}

export interface QueryTabProps {
  tab: Tab;
  source: DataExplorerSource;
  /** The source's whole schema, for SQL completion. */
  schema: DataExplorerSchema | null;
  /** The objects the tree listed and the fields of the ones described: the words of the other languages. */
  known: CompletionContext;
  /** The page's handle on the active editor (insertion at the cursor from the tree). */
  handle: MutableRefObject<CodeEditorHandle | null>;
  /** Set to the tab's actions while it is shown (for the page's shortcuts). */
  actionsRef: MutableRefObject<QueryTabActions | null>;
  state: TabRunState | undefined;
  onText: (text: string) => void;
  onParameters: (update: (prev: ParameterRow[]) => ParameterRow[]) => void;
  onRun: (spec: RunSpec) => void;
  onCancel: () => void;
  onExplain: (text: string) => void;
  onSave: () => void;
  onSaveAs: () => void;
}

/** Whether the row of `name` is what it was when the run started (`before`: the tab's rows then, as JSON). */
function sameRow(before: string, rows: readonly ParameterRow[], name: string): boolean {
  try {
    return JSON.stringify(rowOf(JSON.parse(before) as ParameterRow[], name)) === JSON.stringify(rowOf(rows, name));
  } catch {
    return false;
  }
}

/** The editor area of a query tab: the editor, the parameters panel and the bar (Run, Cancel, Explain, Format, templates). */
export default function QueryTab({ tab, source, schema, known, handle, actionsRef, state, onText, onParameters, onRun, onCancel, onExplain, onSave, onSaveAs }: QueryTabProps) {
  const { t } = useI18n();
  const { t: kitT } = useKitText();
  const language = editorLanguageOf(source);
  const isSql = language === 'sql';
  const { apiBase, user, notify } = useConsole();
  const scope = parameterScope(apiBase, user.id);
  const usesParameters = hasParameters(source);
  const rows = useMemo(() => tab.parameters ?? [], [tab.parameters]);
  const style = useMemo(() => parameterStyleFor(source), [source]);
  const parameters = useMemo(() => (usesParameters ? queryParameters(tab.text, style) : []), [usesParameters, tab.text, style]);
  const names = useMemo(() => parameters.map(p => p.name), [parameters]);
  const problemNames = usesParameters ? parameterProblems(rows, names).map(p => p.name) : [];
  const fixReason = problemNames.length > 0 ? kitT('formFixFields', { fields: problemNames.join(', ') }) : '';
  // `@` offers the names of this text and the ones the tab remembers (a new name is just typed)
  const completionNames = useMemo(() => [...new Set([...names, ...rows.map(r => r.name.trim().replace(/^[@:]/, '')).filter(Boolean)])], [names, rows]);
  const completions = useMemo(() => completionsFor(source, known), [source, known]);

  // The values kept for this query text come back for the names that have no row yet
  const detected = names.join(',');
  useEffect(() => {
    if (!usesParameters) return;
    onParameters(before => {
      const saved = loadParameters(source.name, tab.text, scope);
      return saved ? withRestoredNames(before, detected ? detected.split(',') : [], name => saved.find(r => r.name === name)) : before;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id, source.name, detected, usesParameters]);

  // The panel opens by itself the first time the text has a parameter; the reader's choice (the toggle, the header) is remembered per
  // tab and respected from then on. A Run that finds a missing value opens it again, without changing what is remembered.
  const [panelOpen, setPanelOpen] = useState(() => loadPanelOpen(scope, tab.id) ?? names.length > 0);
  const hadParameters = useRef(names.length > 0);
  useEffect(() => {
    if (names.length > 0 && !hadParameters.current && loadPanelOpen(scope, tab.id) === undefined) setPanelOpen(true);
    hadParameters.current = names.length > 0;
  }, [names.length, scope, tab.id]);
  // The one-time hint about @name: until it is dismissed or a parameter has been used
  const [hintSeen, setHintSeen] = useState(() => parametersHintSeen());
  // Used means a value was given: a half-typed name on the way to another is not the first use of a parameter
  const usedParameter = names.some(n => hasContent(rowOf(rows, n)));
  if (usedParameter && !hintSeen) setHintSeen(true);
  useEffect(() => {
    if (usedParameter) markParametersHintSeen();
  }, [usedParameter]);
  // One name goes and one comes in the same edit (a name typed on, or renamed): its value and type go with it
  const previousNames = useRef(names);
  useEffect(() => {
    const before = previousNames.current;
    previousNames.current = names;
    const gone = before.filter(n => !names.includes(n));
    const added = names.filter(n => !before.includes(n));
    if (gone.length !== 1 || added.length !== 1) return;
    onParameters(prev => {
      const next = renameRow(prev, gone[0], added[0]);
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detected]);
  const toggleOpen = (open: boolean) => {
    setPanelOpen(open);
    savePanelOpen(scope, tab.id, open);
  };
  const [view, setViewState] = useState<PanelView>(() => loadPanelView(scope, tab.id));
  const setView = (next: PanelView) => {
    setViewState(next);
    savePanelView(scope, tab.id, next);
  };
  const raw = useRawParameters({ rows, names, onRows: useCallback((next: ParameterRow[]) => onParameters(() => next), [onParameters]) });
  // While the JSON document is the view, a document that does not parse (or says something no parameter can be) stops Run
  const rawReason = usesParameters && names.length > 0 && view === 'raw' ? rawBlockText(t, raw) : '';
  const blockedReason = rawReason || fixReason;
  const section = useRef<HTMLElement>(null);
  const paneSize = useContainerSize(section);
  const wide = paneSize.width >= WIDE_PANE;
  // Run found a parameter without a value: what is missing, and where the focus goes
  const [attempt, setAttempt] = useState<{ names: string[]; key: string } | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ name: string } | null>(null);
  // The message goes away by itself once the rows or the text are not the ones Run was refused for
  const stateKey = `${JSON.stringify(rows)}\n${tab.text}`;
  const missing = attempt && attempt.key === stateKey ? attempt.names : [];
  /** Whether `text` can be sent: when a parameter it uses has no value, it is not, and the panel shows which. */
  const hasEveryParameter = (text: string): boolean => {
    if (!usesParameters) return true;
    const names = missingParameterNames(text, latest.current.rows, style);
    if (!names.length) return true;
    setAttempt({ names, key: `${JSON.stringify(latest.current.rows)}\n${latest.current.text}` });
    setPanelOpen(true);
    setViewState('form');
    setFocusRequest({ name: names[0] });
    return false;
  };

  // The server refused a value (`invalid_parameter`, "Invalid parameter @name: ..."): its field is shown with the message until the value changes
  const finished = state?.run?.status === 'done' ? state.run : undefined;
  const refusal = finished?.outcome?.kind === 'refused' && finished.outcome.code === 'invalid_parameter' ? finished.outcome.message : undefined;
  const refusedName = refusal === undefined ? undefined : /Invalid parameter [@:]?([A-Za-z0-9_]+)/.exec(refusal)?.[1];
  const [shownRefusal, setShownRefusal] = useState<number>();
  if (finished && refusal !== undefined && refusedName && names.includes(refusedName) && shownRefusal !== finished.seq) {
    setShownRefusal(finished.seq);
    setPanelOpen(true);
    setViewState('form');
    setFocusRequest({ name: refusedName });
  }
  const serverProblems = finished && refusal !== undefined && refusedName && names.includes(refusedName) && sameRow(finished.tabParameters, rows, refusedName) ? { [refusedName]: refusal } : undefined;

  const [selected, setSelected] = useState('');
  const selectParameter = (p: QueryParameter) => handle.current?.select(p.from, p.to);
  const marks = useMemo<ParameterMarks | undefined>(() => !usesParameters ? undefined : {
    find: text => placeholderRanges(text, style),
    describe: name => {
      const row = rowOf(rows, name);
      const missing = isMissing(row);
      return { missing, text: missing ? t('dataExplorer.parameterNoValue', { name }) : `${name} = ${parameterSummaryValue(row)}` };
    },
  }, [usesParameters, rows, t, style]);
  const latest = useRef({ text: tab.text, selected, blocked: blockedReason, rows });
  useEffect(() => { latest.current = { text: tab.text, selected, blocked: blockedReason, rows }; });

  const statementUnderCursor = () => statementAt(latest.current.text, handle.current?.cursor() ?? 0, language, sqlDialectFor(source));
  /** What a plain run sends: the selection when there is one, else everything. */
  const runDefault = () => {
    const { selected: picked, text, blocked } = latest.current;
    if (!text.trim() || blocked) return;
    if (!hasEveryParameter(picked.trim() ? picked : text)) return;
    if (picked.trim()) onRun({ mode: 'selection', text: picked });
    else onRun({ mode: 'all' });
  };
  const runStatement = () => {
    const { text, blocked } = latest.current;
    if (!text.trim() || blocked) return;
    if (!isSql) return hasEveryParameter(text) ? onRun({ mode: 'all' }) : undefined;
    const at = statementUnderCursor();
    if (at.problem) return notify(t('editor.statementUnterminated'), 'error');
    if (at.text && hasEveryParameter(at.text)) onRun({ mode: 'statement', text: at.text, statementIndex: at.index });
  };
  // The editor keeps the callbacks it was given, so it is given ones that always call the latest
  const actions = useRef({ runDefault, runStatement });
  useEffect(() => { actions.current = { runDefault, runStatement }; });
  const onRunKey = useCallback(() => actions.current.runDefault(), []);
  const onRunStatementKey = useCallback(() => actions.current.runStatement(), []);

  const explain = () => {
    const picked = latest.current.selected;
    if (picked.trim() || !isSql) return onExplain(picked.trim() ? picked : tab.text);
    const at = statementUnderCursor();
    if (at.problem) return notify(t('editor.statementUnterminated'), 'error');
    onExplain(at.text || tab.text);
  };
  const format = () => {
    const result = formatQueryResult(tab.text, language, sqlDialectFor(source));
    if (result.problem) notify(t('editor.formatUnterminated'), 'error');
    else if (result.text !== tab.text) handle.current?.format(result.text);
  };
  // The page's shortcuts (focus outside the editor) go through the same functions as the buttons and the editor's keys
  useEffect(() => {
    actionsRef.current = { run: runDefault, runStatement, explain, format, toggleParameters: usesParameters ? () => toggleOpen(!panelOpen) : undefined };
    return () => { actionsRef.current = null; };
  });

  /** `@name` at the cursor, the name selected so the person types over it (a name the text already uses is not reused). */
  const insertParameter = () => {
    const text = latest.current.text;
    const cursor = handle.current?.cursor() ?? text.length;
    let name = 'name';
    for (let n = 2; names.includes(name); n++) name = `name${n}`;
    const lead = latest.current.selected === '' && /\w/.test(text[cursor - 1] ?? '') ? ' ' : '';
    handle.current?.insert(`${lead}@${name}`, { from: lead.length + 1, to: lead.length + 1 + name.length });
  };
  const runText = selected.trim() ? selected : tab.text;
  const showPanel = usesParameters && (panelOpen || parameters.length > 0);
  const side = showPanel && wide && panelOpen && parameters.length > 0;
  const previewRequest = buildRunRequest(runText, rows, usesParameters, style);
  const panel = showPanel && (
    <ParametersPanel
      parameters={parameters}
      rows={rows}
      serverProblems={serverProblems}
      onPatch={(name, patch) => onParameters(prev => patchRow(prev, names, name, patch))}
      open={panelOpen}
      onOpenChange={toggleOpen}
      focusRequest={focusRequest}
      layout={side ? 'side' : 'stacked'}
      onRun={runDefault}
      onEscape={() => handle.current?.focus()}
      onSelectName={selectParameter}
      view={view}
      onViewChange={setView}
      rawView={<RawView raw={raw} rows={rows} names={names} fixedHeight={!side} onRun={runDefault} />}
      previewView={<PreviewView source={source} request={previewRequest} rewritten={previewRequest.query !== runText} selection={selected.trim() !== ''} fixedHeight={!side} />}
      emptyExample={exampleFor(language)}
      onInsert={insertParameter}
    />
  );

  return (
    <section ref={section} className="p-3 pb-0 min-w-0 flex flex-col h-full min-h-0 overflow-hidden" aria-label={tab.title}>
      {source.readOnly === true && <p className="shrink-0 mb-2 text-xs text-subtle">{t('dataExplorer.readOnlyHint')}</p>}
      {source.readOnly === false && !source.capabilities && <p className="shrink-0 mb-2 text-xs text-subtle">{t('dataExplorer.noConfirmHint')}</p>}
      {/* Editor and parameters scroll together when the pane is too small for both; the bar below never moves */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
        <div className="flex-1 min-h-[11rem] flex gap-3">
          <div className="flex-1 min-w-0 min-h-0">
            <QueryEditor
              tabId={tab.id}
              source={source}
              value={tab.text}
              onChange={onText}
              schema={schema}
              parameters={completionNames}
              parameterMarks={marks}
              completions={completions}
              handle={handle}
              onRun={onRunKey}
              onRunStatement={onRunStatementKey}
              onSelection={setSelected}
            />
          </div>
          {side && <div className="w-80 shrink-0 min-h-0">{panel}</div>}
        </div>
        {showPanel && !side && panelOpen && (
          <div className="shrink-0 mt-2 flex flex-col" style={{ maxHeight: Math.max(160, Math.round(paneSize.height * 0.4)) }}>{panel}</div>
        )}
      </div>
      {/* Collapsed, the header with the values stays above the bar: clicking it opens the panel */}
      {showPanel && !panelOpen && <div className="shrink-0 mt-2 flex flex-col">{panel}</div>}
      <div className="shrink-0 py-2 space-y-1.5">
        {missing.length > 0 && (
          <p role="alert" className="text-xs text-error">{t('dataExplorer.parameterMissing', { names: missing.join(', ') })}</p>
        )}
        <QueryBar
          tabId={tab.id}
          source={source}
          empty={!tab.text.trim()}
          hasSelection={selected.trim() !== ''}
          blockedReason={blockedReason}
          // A run that is still going is shown (Cancel, the timer) whichever source the tab shows now: Run waits for it
          run={state?.run && (state.run.source === source.name || state.run.status === 'running') ? state.run : undefined}
          explaining={state?.plan?.status === 'loading'}
          onRun={runDefault}
          onCancel={onCancel}
          onExplain={explain}
          onFormat={format}
          onSave={onSave}
          onSaveAs={onSaveAs}
          // Through the editor, so Undo brings the person's text back
          onTemplate={query => (handle.current ? handle.current.format(query) : onText(query))}
          parameters={usesParameters ? { count: parameters.length, missing: parameters.some(p => isMissing(rowOf(rows, p.name))), open: panelOpen, onToggle: () => toggleOpen(!panelOpen), hint: !hintSeen && parameters.length === 0, onDismissHint: () => { markParametersHintSeen(); setHintSeen(true); } } : undefined}
        />
      </div>
    </section>
  );
}
