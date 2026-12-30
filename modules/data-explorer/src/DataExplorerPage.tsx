import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ErrorBoundary, ErrorState, PageHeader, Select, ShortcutSheet, Skeleton, SkeletonGroup, detectSqlDialect, serverPluginMarketplaceHref,
  tabId, useAsync, useConfirm, useConsole, usePageContext, useQueryParams, useShortcuts, type CodeEditorHandle, type SqlDialectName,
} from '@qodalis/console-kit';
import {
  getDataExplorerSchema, getDataExplorerSources, getSourceTypes, listObjects,
  type DataExplorerObject, type DataExplorerSchema, type DataExplorerSource, type SavedQuery,
} from './api';
import AccessTab from './access/AccessTab';
import { capabilitiesOf, hasAccess, hasParameters, hasRelations, parameterStyleFor, termsOf } from './capabilities';
import HistoryList from './history/HistoryList';
import { useI18n, type Translate } from './i18n';
import Workbench, { type Area } from './layout/Workbench';
import ObjectTab from './ObjectTab';
import DiagramTab from './relations/DiagramTab';
import SourceTools from './relations/SourceTools';
import { SchemaPanel } from './legacy/SchemaPanel';
import { loadParameters, missingParameterNames, parameterProblems, parameterScope, queryParameterNames, rowsFromParameters, withRestoredNames, type ParameterRow } from './parameters';
import QueryTab, { type QueryTabActions } from './QueryTab';
import ResultsPane from './results/ResultsPane';
import Section from './saved/Section';
import SavedList from './saved/SavedList';
import { useSaveFlow } from './saved/useSaveFlow';
import { useSavedQueries } from './saved/useSavedQueries';
import { useResultsUi } from './results/useResultsUi';
import { useRun } from './run/useRun';
import { shortcutBindings, sheetEntries } from './shortcuts';
import SourcePicker from './SourcePicker';
import { AddSourceDialog } from './AddSourceDialog';
import { SourcesPanel } from './SourcesPanel';
import { clearAllHistory, onHistoryStorageFull, type HistoryEntry } from './state/history';
import { loadLayout, saveLayout, type Layout } from './state/layout';
import {
  loadTabs, loadWindowActive, readStoredTabs, saveTabs, saveWindowActive, tabsReducer, tabsStorageKey, canOpen, emptyTab, findAccessTab, findDiagramTab, findObjectTab, findSavedTab, isDirty,
  isoNow, nextQueryTitle, MAX_TABS, type Tab, type TabsAction, type TabsState,
} from './state/tabs';
import TabStrip, { TAB_PREFIX } from './TabStrip';
import { capitalize, noun, nouns } from './terms';
import { nameForQuery, starterQuery, type ObjectHandlers } from './tree/actions';
import DescribePanel from './tree/DescribePanel';
import ObjectTree from './tree/ObjectTree';
import { useDescriptions } from './tree/useObjects';
import { BUTTON } from './ui';
import { applyIntent, intentOf, newTabId, urlFor } from './url';

/** The tabs' reducer, stamping every change of a tab with the time (two windows keep the newer copy of a tab). */
const reduce = (state: TabsState, action: TabsAction): TabsState => tabsReducer(state, action, isoNow);

/** A tab is being edited here while its text or parameters changed in this window during the last 5 seconds. */
const EDITING_MS = 5000;

/**
 * An object tab of a source that cannot browse (it lost the capability, or the tab was stored by a newer server) becomes a
 * query tab holding the object's starter query: a tab that could only say "cannot browse" is never restored.
 */
function withoutUnbrowsable(state: TabsState, sources: readonly DataExplorerSource[]): TabsState {
  let changed = false;
  const tabs = state.tabs.map((tab): Tab => {
    const from = tab.kind === 'object' && tab.object ? sources.find(s => s.name === tab.source) : undefined;
    if (!from || capabilitiesOf(from).browse) return tab;
    changed = true;
    const text = starterQuery(from, { name: tab.object ?? '', label: tab.object ?? '', type: tab.objectType ?? '', ...(tab.objectSubtype ? { subtype: tab.objectSubtype } : {}) });
    return { id: tab.id, title: tab.title, kind: 'query', source: tab.source, text, baseline: text, ...(tab.updatedAt ? { updatedAt: tab.updatedAt } : {}) };
  });
  return changed ? { ...state, tabs } : state;
}

/** A diagram or access tab of a source that lost that capability (or no longer exists as one) becomes an empty query tab. */
function withoutUnsupported(state: TabsState, sources: readonly DataExplorerSource[]): TabsState {
  let changed = false;
  const tabs = state.tabs.map((tab): Tab => {
    if (tab.kind !== 'diagram' && tab.kind !== 'access') return tab;
    const from = sources.find(s => s.name === tab.source);
    if (!from || (tab.kind === 'diagram' ? hasRelations(from) : hasAccess(from))) return tab;
    changed = true;
    return { id: tab.id, title: tab.title, kind: 'query', source: tab.source, text: '', baseline: '', ...(tab.updatedAt ? { updatedAt: tab.updatedAt } : {}) };
  });
  return changed ? { ...state, tabs } : state;
}

/** What a restored object tab knows of its object (the tree's own record is gone after a reload): name, type and subtype. */
function restoredObject(tab: Tab): DataExplorerObject | undefined {
  return tab.object && tab.objectType ? { name: tab.object, label: tab.object, type: tab.objectType, ...(tab.objectSubtype ? { subtype: tab.objectSubtype } : {}) } : undefined;
}

/** What the keys do inside a diagram, for the shortcut sheet (they work while the diagram has the focus). */
function diagramSheet(t: Translate): { keys: string; label: string }[] {
  return [
    { keys: 'ArrowRight', label: t('diagram.sc_move') },
    { keys: 'Enter', label: t('diagram.sc_open') },
    { keys: 'Escape', label: t('diagram.sc_clear') },
    { keys: '+', label: t('diagram.sc_zoomIn') },
    { keys: '-', label: t('diagram.sc_zoomOut') },
    { keys: 'F', label: t('diagram.sc_fit') },
    { keys: '1', label: t('diagram.sc_actual') },
  ];
}

/** Place of the page (the sources on the left, the query editor on the right) while the sources load. */
function ExplorerSkeleton({ label }: { label: string }) {
  return (
    <SkeletonGroup label={label} className="grid grid-cols-1 lg:grid-cols-[16rem_minmax(0,1fr)] gap-4">
      <div className="space-y-2">
        <Skeleton className="h-2.5 w-16" />
        {[0, 1, 2].map(i => (
          <div key={i} className="p-3 rounded-xl border border-border bg-surface space-y-2">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-2.5 w-full" />
            <Skeleton className="h-4 w-20 rounded-full" />
          </div>
        ))}
      </div>
      <div className="bg-surface border border-border rounded-xl p-4 space-y-3">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-36 w-full rounded-lg" />
        <Skeleton className="h-7 w-20 rounded-lg ml-auto" />
      </div>
    </SkeletonGroup>
  );
}

/** The whole schema of a SQL source, loaded once per source for the editor's completion (the left pane pages its own view). */
function useCompletionSchema(source: DataExplorerSource | undefined, refreshToken: number): DataExplorerSchema | null {
  const { fetch } = useConsole();
  const [schemas, setSchemas] = useState<Record<string, DataExplorerSchema | null>>({});
  const requested = useRef(new Set<string>());
  const seenToken = useRef(refreshToken);
  const name = source?.name;
  const isSql = source?.language.toLowerCase() === 'sql';
  useEffect(() => {
    // The page's Refresh asks every source's schema again, and the server reads it again instead of answering from its cache
    if (seenToken.current !== refreshToken) {
      seenToken.current = refreshToken;
      requested.current.clear();
    }
    if (!name || !isSql || requested.current.has(name)) return;
    requested.current.add(name);
    getDataExplorerSchema(fetch, name, refreshToken > 0).then(
      schema => setSchemas(prev => ({ ...prev, [name]: schema })),
      () => setSchemas(prev => ({ ...prev, [name]: null })),
    );
  }, [fetch, name, isSql, refreshToken]);
  return name ? schemas[name] ?? null : null;
}

/** Queries the server's data sources in tabs: pick a source, write or pick a query, run it and read the rows. */
function Explorer({ sources, refreshToken, manage, select, onSelected }: {
  sources: DataExplorerSource[];
  refreshToken: number;
  /** The picker's entries to add and manage sources (the caller holds `data:admin`); `onAdd` only when a source plugin is installed. */
  manage?: { onAdd?: () => void; onManage: () => void };
  /** A source just saved: the active tab takes it once the list has it. */
  select: string | null;
  onSelected: () => void;
}) {
  const { t } = useI18n();
  const { fetch, apiBase, user, notify } = useConsole();
  const [params, setParams] = useQueryParams();
  const title = (n: number) => t('dataExplorer.tabTitle', { n });

  // The link is read once, as an intent, when the page opens (see `applyIntent`); afterwards the URL only follows the state
  const [start] = useState(() => {
    const intent = intentOf(params);
    const first = intent.source && sources.some(s => s.name === intent.source) ? intent.source : sources[0].name;
    const stored = withoutUnsupported(withoutUnbrowsable(loadTabs(user.id, apiBase, first, { id: newTabId(), title: title(1) }), sources), sources);
    const own = loadWindowActive(user.id, apiBase, stored.tabs);
    return applyIntent(own ? { ...stored, active: own } : stored, intent, { sources: sources.map(s => s.name), id: newTabId(), title, clock: isoNow });
  });
  const [state, rawDispatch] = useReducer(reduce, start.state);
  // Written while rendering (not in an effect): an effect of a child (the editor area of a tab that has just opened) runs before this component's and reads it
  const stateRef = useRef(state);
  stateRef.current = state;

  // Which tabs the person is typing in here (their text is not replaced by another window's)
  const editedAt = useRef(new Map<string, number>());
  const editing = useCallback((id: string) => Date.now() - (editedAt.current.get(id) ?? 0) < EDITING_MS, []);
  const dispatch = useCallback((action: TabsAction) => {
    if (action.type === 'setText' || action.type === 'setParameters') editedAt.current.set(action.id, Date.now());
    rawDispatch(action);
  }, []);

  // Tabs are kept 300 ms after the last change (merged with what another window stored), and at once when the page closes
  // When the browser's storage is full the page says so once (a notice with a Clear history action), whether the tabs or the history failed
  const [storageFull, setStorageFull] = useState(false);
  const storageSaid = useRef(false);
  const reportStorageFull = useCallback(() => {
    if (storageSaid.current) return;
    storageSaid.current = true;
    setStorageFull(true);
  }, []);
  useEffect(() => onHistoryStorageFull(reportStorageFull), [reportStorageFull]);
  const persist = useCallback(() => {
    if (!saveTabs(user.id, apiBase, stateRef.current, editing)) reportStorageFull();
  }, [user.id, apiBase, editing, reportStorageFull]);
  useEffect(() => {
    const timer = setTimeout(persist, 300);
    return () => clearTimeout(timer);
  }, [state, persist]);
  useEffect(() => {
    window.addEventListener('pagehide', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, [persist]);
  // Another window changed the tabs: take its new tabs and its newer text for the tabs not being typed in here
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== tabsStorageKey(user.id, apiBase)) return;
      const stored = readStoredTabs(user.id, apiBase);
      if (stored) rawDispatch({ type: 'merge', stored, editing });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [user.id, apiBase, editing]);
  // The active tab is this window's own (session storage)
  useEffect(() => saveWindowActive(user.id, apiBase, state.active), [user.id, apiBase, state.active]);

  const [layout, setLayout] = useState<Layout>(loadLayout);
  const changeLayout = (next: Layout) => {
    setLayout(next);
    saveLayout(next);
  };
  const [area, setArea] = useState<Area>('query');

  // The runs of the tabs (each tab runs on its own; the state is in memory) and the editor's handle for insertion at the cursor
  const runner = useRun({
    sources,
    getTab: id => stateRef.current.tabs.find(x => x.id === id),
    onSettled: (id, { clean }) => {
      if (clean) dispatch({ type: 'markClean', id });
      if (stateRef.current.active === id) setArea('results');
    },
    shown: () => stateRef.current.active,
  });
  const resultsUi = useResultsUi();
  const store = useSavedQueries(sources);
  const flow = useSaveFlow({ store, sources, dispatch, getTab: id => stateRef.current.tabs.find(x => x.id === id) });
  const { confirm, dialog: closeDialog } = useConfirm();
  const [sheetOpen, setSheetOpen] = useState(false);
  const editorHandle = useRef<CodeEditorHandle | null>(null);
  const queryActions = useRef<QueryTabActions | null>(null);
  // The names the tree has listed per source this session (the editor completes with them)
  // (a Refresh starts the lists again)
  const [listedState, setListed] = useState<{ token: number; names: Record<string, readonly string[]> }>({ token: refreshToken, names: {} });
  const listed = listedState.token === refreshToken ? listedState.names : {};
  const addListed = (sourceName: string, names: string[]) => setListed(prev => {
    const current = prev.token === refreshToken ? prev.names : {};
    const before = current[sourceName] ?? [];
    const merged = [...before, ...names.filter(name => !before.includes(name))];
    return merged.length === before.length && prev.token === refreshToken ? prev : { token: refreshToken, names: { ...current, [sourceName]: merged } };
  });

  // The tree's objects: what is known of the ones opened in tabs, the details cache, and the object the side panel describes
  const descriptions = useDescriptions();
  const known = useRef(new Map<string, DataExplorerObject>());
  const [describing, setDescribing] = useState<{ source: string; object: DataExplorerObject } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  /** Closes the describe panel. Opened from a menu, the item that had the focus is gone: the focus goes to the open tab, not to the page's body. */
  const closeDescribe = () => {
    setDescribing(null);
    setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body) panelRef.current?.focus();
    }, 0);
  };
  // Refresh also forgets what the page learned of the sources' objects
  useEffect(() => {
    if (refreshToken > 0) descriptions.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken]);

  const tab: Tab | undefined = state.tabs.find(x => x.id === state.active) ?? state.tabs[0];
  useEffect(() => {
    if (!select || !tab || !sources.some(s => s.name === select)) return;
    dispatch({ type: 'setSource', id: tab.id, source: select });
    onSelected();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [select, sources]);
  const source = tab ? sources.find(s => s.name === tab.source) : undefined;
  usePageContext(source && {
    plugin: 'data-explorer',
    kind: 'source',
    id: source.name,
    title: source.name,
    data: { language: source.language, ...(source.dialect ? { dialect: source.dialect } : {}), ...(source.readOnly !== undefined ? { readOnly: source.readOnly } : {}) },
  });
  const dialect: SqlDialectName = source && source.language.toLowerCase() === 'sql' ? detectSqlDialect(source) : 'standard';
  const completionSchema = useCompletionSchema(source, refreshToken);

  // The URL follows the state: the active tab and its source, nothing read back
  const tabIdsKey = state.tabs.map(x => x.id).join(',');
  useEffect(() => {
    if (!tab) return;
    const next = urlFor(params, { id: tab.id, source: tab.source }, tabIdsKey.split(','));
    if (next !== params) setParams(() => next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab?.id, tab?.source, params, tabIdsKey]);

  // What the link asked for beyond the tabs, once: a source the server does not have is told, an object is looked for in the
  // server's list and opened (`?source=&object=`)
  const intentHandled = useRef(false);
  useEffect(() => {
    if (intentHandled.current) return;
    intentHandled.current = true;
    for (const notice of start.notices) notify(t('dataExplorer.urlSourceMissing', { name: notice.name }), 'error');
    const wanted = start.object;
    if (!wanted) return;
    const target = sources.find(s => s.name === wanted.source);
    const thing = noun(t, target ? termsOf(target).object : 'object');
    const missing = () => notify(t('tree.objectMissing', { source: wanted.source, thing, name: wanted.name }), 'error');
    if (!target || !capabilitiesOf(target).objects) {
      missing();
      return;
    }
    void listObjects(fetch, wanted.source, { q: wanted.name, size: 100 }).then(outcome => {
      const object = outcome.kind === 'ok' ? outcome.data.items.find(item => item.name === wanted.name) : undefined;
      if (object) openObject(wanted.source, object);
      else missing();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The tab of an object of the tree (an existing tab of it is shown again). */
  function openObject(sourceName: string, object: DataExplorerObject) {
    // A source that cannot browse has no object tab: the object opens as a query with its starter query
    const target = sources.find(s => s.name === sourceName);
    if (target && !capabilitiesOf(target).browse) {
      queryObject(target, object);
      return;
    }
    known.current.set(`${sourceName}\n${object.name}`, object);
    const current = stateRef.current;
    if (!findObjectTab(current, sourceName, object.name) && !canOpen(current)) {
      notify(t('dataExplorer.tabLimit', { max: MAX_TABS }), 'error');
      return;
    }
    dispatch({
      type: 'openObject', id: newTabId(), title: object.label, source: sourceName, object: object.name,
      objectType: object.type, objectSubtype: object.subtype,
    });
    setArea('query');
  }
  /** The diagram of a source's relations (the tab that has it is shown instead), focused on an object when one is given. */
  function openDiagram(sourceName: string, namespace?: string, focus?: string) {
    const current = stateRef.current;
    if (!findDiagramTab(current, sourceName, namespace) && !canOpen(current)) {
      notify(t('dataExplorer.tabLimit', { max: MAX_TABS }), 'error');
      return;
    }
    dispatch({ type: 'openDiagram', id: newTabId(), title: t('diagram.tabTitle', { source: sourceName }), source: sourceName, ...(namespace ? { namespace } : {}), ...(focus !== undefined ? { focus } : {}) });
    setArea('query');
  }
  /** The Access tab of a source (the tab that has it is shown instead). */
  function openAccess(sourceName: string) {
    const current = stateRef.current;
    if (!findAccessTab(current, sourceName) && !canOpen(current)) {
      notify(t('dataExplorer.tabLimit', { max: MAX_TABS }), 'error');
      return;
    }
    dispatch({ type: 'openAccess', id: newTabId(), title: t('access.tabTitle', { source: sourceName }), source: sourceName });
    setArea('query');
  }
  /** A new query tab with the starter query of an object (it is not run). */
  function queryObject(target: DataExplorerSource, object: DataExplorerObject) {
    const current = stateRef.current;
    if (!canOpen(current)) {
      notify(t('dataExplorer.tabLimit', { max: MAX_TABS }), 'error');
      return;
    }
    dispatch({ type: 'open', id: newTabId(), title: nextQueryTitle(current.tabs, title), source: target.name, text: starterQuery(target, object) });
    setArea('query');
  }
  /** Puts text at the editor's cursor (replacing the selection); without an editor, at the end of the active query tab's text. */
  function insertIntoActiveTab(text: string) {
    const current = stateRef.current;
    const active = current.tabs.find(x => x.id === current.active);
    if (!active || active.kind !== 'query') return;
    const handle = editorHandle.current;
    if (handle) {
      // Next to a word it keeps a space apart; after a space, a bracket, a comma or a dot, or at the start, it goes as it is
      const at = handle.cursor();
      const before = active.text[at - 1];
      const after = active.text[at];
      handle.insert(`${before && !/[\s(,.]/.test(before) ? ' ' : ''}${text}${after && /\w/.test(after) ? ' ' : ''}`);
      return;
    }
    const gap = active.text === '' || /\s$/.test(active.text) ? '' : ' ';
    dispatch({ type: 'setText', id: active.id, text: `${active.text}${gap}${text}` });
  }

  const addTab = () => {
    if (!canOpen(state)) return;
    const from = source?.name ?? tab?.source ?? sources[0].name;
    dispatch({ type: 'open', id: newTabId(), title: nextQueryTitle(state.tabs, title), source: from });
    setArea('query');
  };
  const closeTab = (id: string) => {
    dispatch({ type: 'close', id, fresh: { id: newTabId(), title: title(1) } });
    runner.forget(id);
    resultsUi.forget(id);
  };
  /** Closes a tab; a tab whose text changed since it was last run or saved asks first. */
  async function requestClose(id: string) {
    const target = stateRef.current.tabs.find(x => x.id === id);
    if (!target) return;
    if (isDirty(target)) {
      const ok = await confirm({
        title: t('dataExplorer.closeTabTitle'),
        message: t('dataExplorer.closeTabMessage', { name: target.title }),
        confirmLabel: t('dataExplorer.closeTabConfirm'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    closeTab(id);
  }
  /** A new query tab holding `text` (clean: it can be had again from where it came); false at the limit of tabs. */
  function openText(sourceName: string, tabTitle: string, text: string, extra: { savedId?: string; parameters?: ParameterRow[] } = {}): string | undefined {
    const current = stateRef.current;
    if (!canOpen(current)) {
      notify(t('dataExplorer.tabLimit', { max: MAX_TABS }), 'error');
      return undefined;
    }
    const id = newTabId();
    dispatch({ type: 'open', id, title: tabTitle, source: sourceName, text, baseline: text, ...extra });
    setArea('query');
    return id;
  }
  /** A saved query opens in a tab of its own; the tab that already has it is shown instead. */
  function openSaved(entry: SavedQuery, sourceName: string) {
    const existing = findSavedTab(stateRef.current, entry.id);
    if (existing) {
      dispatch({ type: 'activate', id: existing.id });
      setArea('query');
      return;
    }
    openText(entry.source ?? sourceName, entry.name, entry.query, { savedId: entry.id, parameters: rowsFromParameters(entry.parameters) });
  }
  const historyTitle = () => nextQueryTitle(stateRef.current.tabs, title);
  /** "Run again": a new tab with the text, and its parameters filled from the values kept for it; run when they are complete. */
  function runHistory(entry: HistoryEntry) {
    const target = sources.find(s => s.name === entry.source);
    const named = target && hasParameters(target) ? queryParameterNames(entry.text, parameterStyleFor(target)) : [];
    const kept = named.length ? loadParameters(entry.source, entry.text, parameterScope(apiBase, user.id)) : undefined;
    const rows = named.length ? withRestoredNames([], named, name => kept?.find(r => r.name === name)) : [];
    const id = openText(entry.source, historyTitle(), entry.text, { parameters: rows });
    // A query with parameters that still need a value is opened for the person to fill in, not sent without them
    const complete = named.length === 0 || (kept !== undefined && named.every(n => kept.some(r => r.name === n)));
    if (id && complete && parameterProblems(rows, named).length === 0 && missingParameterNames(entry.text, rows, target ? parameterStyleFor(target) : 'generic').length === 0) {
      runner.run({ ...emptyTab(id, '', entry.source), text: entry.text, baseline: entry.text, parameters: rows });
    }
  }
  const setText = (text: string) => tab && dispatch({ type: 'setText', id: tab.id, text });
  /** A table of the legacy list: its query fills an empty tab and opens a new one otherwise (the tab's own text is never replaced unasked). */
  const pickLegacy = (text: string) => {
    if (!tab || !source) return;
    if (tab.kind === 'query' && !tab.text.trim()) setText(text);
    else openText(source.name, historyTitle(), text);
  };

  /** The tab's parameter rows through `update` (a row list in, a row list out). */
  const updateParameters = (id: string, update: (prev: ParameterRow[]) => ParameterRow[]) => {
    const before = stateRef.current.tabs.find(x => x.id === id)?.parameters ?? [];
    const next = update(before);
    if (next !== before) dispatch({ type: 'setParameters', id, parameters: next });
  };
  // A question about a write is withdrawn when the tab's text or parameters change
  const tabParameters = JSON.stringify(tab?.parameters ?? []);
  useEffect(() => {
    if (tab) runner.withdraw(tab.id, tab.text, tabParameters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab?.id, tab?.text, tabParameters]);

  const caps = capabilitiesOf(source);
  const handlers: ObjectHandlers | undefined = source && tab && {
    onOpen: object => openObject(source.name, object),
    onQuery: object => queryObject(source, object),
    onDescribe: object => setDescribing({ source: source.name, object }),
    onInsert: tab.kind === 'query' ? object => insertIntoActiveTab(nameForQuery(source, object.name, object.namespace)) : undefined,
    onDiagram: hasRelations(source) ? object => openDiagram(source.name, undefined, object.name) : undefined,
  };
  const leftPane = (
    <ErrorBoundary label={t('dataExplorer.sources')} resetKeys={[tab?.source]}>
      <div className="p-3 space-y-4">
        <SourcePicker sources={sources} value={tab?.source ?? ''} onChange={name => tab && dispatch({ type: 'setSource', id: tab.id, source: name })} onOpenAccess={target => openAccess(target.name)} refreshToken={refreshToken} onAdd={manage?.onAdd} onManage={manage?.onManage} />
        {source && (
          <div className="bg-control border border-border rounded-lg p-3">
            {caps.objects && handlers ? (
              <>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="text-[10px] text-subtle uppercase tracking-wider font-medium">{capitalize(nouns(t, termsOf(source).object))}</div>
                  <SourceTools source={source} onDiagram={() => openDiagram(source.name)} onAccess={() => openAccess(source.name)} />
                </div>
                <ObjectTree key={`${source.name}:${refreshToken}`} source={source} descriptions={descriptions} handlers={handlers} onListed={names => addListed(source.name, names)} />
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="text-[10px] text-subtle uppercase tracking-wider font-medium">{t('dataExplorer.schema')}</div>
                  <SourceTools source={source} onDiagram={() => openDiagram(source.name)} onAccess={() => openAccess(source.name)} />
                </div>
                <SchemaPanel key={source.name} source={source.name} language={source.language} dialect={dialect} onPick={pickLegacy} />
              </>
            )}
          </div>
        )}
        {source && (
          <>
            <Section title={t('saved.savedTitle')} open={layout.savedOpen} onToggle={savedOpen => changeLayout({ ...layout, savedOpen })}>
              <SavedList
                key={store.mode}
                source={source}
                store={store}
                active={layout.savedOpen}
                onOpen={entry => openSaved(entry, source.name)}
                onOpenTemplate={template => openText(source.name, template.name, template.query)}
                onDeleted={id => dispatch({ type: 'unlink', savedId: id })}
                onRenamed={(id, from, to) => stateRef.current.tabs.filter(x => x.savedId === id && x.title === from).forEach(x => dispatch({ type: 'rename', id: x.id, title: to }))}
              />
            </Section>
            <Section title={t('saved.historyTitle')} open={layout.historyOpen} onToggle={historyOpen => changeLayout({ ...layout, historyOpen })}>
              <HistoryList
                source={source}
                onOpen={entry => openText(entry.source, historyTitle(), entry.text)}
                onInsert={tab?.kind === 'query' ? entry => insertIntoActiveTab(entry.text) : undefined}
                onRun={runHistory}
              />
            </Section>
          </>
        )}
      </div>
    </ErrorBoundary>
  );

  // What the editor completes with beyond the schema: the objects the tree listed and the fields of the ones described
  const listedNames = source ? listed[source.name] : undefined;
  const fieldNames: string[] = [];
  if (source && caps.describe) {
    for (const name of listedNames ?? []) {
      const description = descriptions.get(source.name, name);
      if (description?.status === 'ok') for (const f of description.details.fields) if (!fieldNames.includes(f.name)) fieldNames.push(f.name);
    }
  }
  const fieldsKey = fieldNames.join('\u0001');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const knownWords = useMemo(() => ({ objects: listedNames ?? [], fields: fieldNames }), [listedNames, fieldsKey]);
  const runState = tab ? runner.runs[tab.id] : undefined;

  const objectTab = tab?.kind === 'object' ? tab : undefined;
  const diagramTab = tab?.kind === 'diagram' ? tab : undefined;
  const accessTab = tab?.kind === 'access' ? tab : undefined;
  const panel = tab && (
    <div ref={panelRef} tabIndex={-1} role="tabpanel" aria-labelledby={tabId(TAB_PREFIX, tab.id)} className="h-full min-w-0 focus:outline-none">
      {source && diagramTab ? (
        <ErrorBoundary label={t('diagram.tabTitle', { source: source.name })} resetKeys={[diagramTab.id]}>
          <DiagramTab
            key={diagramTab.id}
            tab={diagramTab}
            source={source}
            onOpenObject={object => openObject(source.name, object)}
            onNamespace={namespace => dispatch({ type: 'diagramNamespace', id: diagramTab.id, namespace })}
          />
        </ErrorBoundary>
      ) : source && accessTab ? (
        <ErrorBoundary label={t('access.tabTitle', { source: source.name })} resetKeys={[accessTab.id]}>
          <AccessTab key={accessTab.id} tab={accessTab} source={source} />
        </ErrorBoundary>
      ) : source && objectTab ? (
        <ErrorBoundary label={t('tree.browseLabel', { name: objectTab.title })} resetKeys={[objectTab.id]}>
          <ObjectTab
            key={objectTab.id}
            tab={objectTab}
            source={source}
            known={known.current.get(`${source.name}\n${objectTab.object ?? ''}`) ?? restoredObject(objectTab)}
            onDescribe={object => setDescribing({ source: source.name, object })}
            onQuery={object => queryObject(source, object)}
          />
        </ErrorBoundary>
      ) : source ? (
        <ErrorBoundary label={t('dataExplorer.query')} resetKeys={[tab.id]}>
          <QueryTab
            key={tab.id}
            tab={tab}
            source={source}
            schema={completionSchema}
            known={knownWords}
            handle={editorHandle}
            actionsRef={queryActions}
            state={runState}
            onText={setText}
            onParameters={update => updateParameters(tab.id, update)}
            onRun={spec => runner.run(tab, spec)}
            onCancel={() => runner.cancel(tab.id)}
            onExplain={text => runner.explain(tab, text)}
            onSave={() => void flow.save(tab)}
            onSaveAs={() => flow.saveAs(tab)}
          />
        </ErrorBoundary>
      ) : (
        <div role="status" className="m-3 p-4 rounded-lg bg-surface border border-border text-sm text-muted space-y-3">
          <p className="font-medium text-heading">{t('dataExplorer.sourceMissing')}</p>
          <p className="text-xs">{t('dataExplorer.sourceMissingHint')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={BUTTON} onClick={() => closeTab(tab.id)}>{t('dataExplorer.closeTab')}</button>
            <Select
              label={t('dataExplorer.moveTab')}
              placeholder={t('dataExplorer.moveTab')}
              width="auto"
              options={sources.map(s => ({ value: s.name, label: s.name }))}
              value={null}
              onChange={name => dispatch({ type: 'setSource', id: tab.id, source: name })}
            />
          </div>
        </div>
      )}
    </div>
  );
  const wholePane = tab !== undefined && tab.kind !== 'query';
  const editor = wholePane ? undefined : panel;

  const resultsArea = (
    <ErrorBoundary label={t('dataExplorer.result')} resetKeys={[tab?.id, runState]}>
      {tab && (
        <ResultsPane
          tabId={tab.id}
          source={source}
          state={runState}
          ui={resultsUi.ui[tab.id]}
          onUi={change => resultsUi.patch(tab.id, change)}
          onUseQuery={setText}
          onConfirm={run => {
            // The token goes with the exact request it was issued for (same source, text, parameters and types)
            if (run.source !== tab.source || run.outcome?.kind !== 'confirmation') return runner.dismiss(tab.id);
            runner.run(tab, { resend: run.request, confirm: { token: run.outcome.confirmation.token } });
          }}
          onDismiss={() => runner.dismiss(tab.id)}
          onHidePlan={() => runner.clearPlan(tab.id)}
        />
      )}
    </ErrorBoundary>
  );

  // The keyboard: one set of bindings for the page. Run and Explain go through the open tab's own functions, so the selection
  // and the statement under the cursor decide here as they do for its buttons and the editor's keys.
  const queryTab = tab?.kind === 'query' && source ? tab : undefined;
  const bindings = shortcutBindings(t, {
    run: queryTab ? () => queryActions.current?.run() : undefined,
    runStatement: queryTab ? () => queryActions.current?.runStatement() : undefined,
    cancel: queryTab ? () => runner.cancel(queryTab.id) : undefined,
    canCancel: () => runState?.run?.status === 'running',
    save: queryTab ? () => void flow.save(queryTab) : undefined,
    swallowSave: !queryTab,
    newTab: canOpen(state) ? addTab : undefined,
    closeTab: tab ? () => void requestClose(tab.id) : undefined,
    gotoTab: n => {
      const target = state.tabs[n - 1];
      if (target) dispatch({ type: 'activate', id: target.id });
    },
    format: queryTab ? () => queryActions.current?.format() : undefined,
    explain: queryTab && caps.explain ? () => queryActions.current?.explain() : undefined,
    parameters: queryTab && source && hasParameters(source) ? () => queryActions.current?.toggleParameters?.() : undefined,
    diagram: source && hasRelations(source) ? () => openDiagram(source.name) : undefined,
    access: source && hasAccess(source) ? () => openAccess(source.name) : undefined,
    help: () => setSheetOpen(true),
    blocked: () => !!document.querySelector('[role="dialog"][aria-modal="true"]'),
  });
  useShortcuts(bindings);

  /** A diagram or access tab words its title from what it shows (so a tab stored by an earlier version heals); two diagrams of one source say which schemas each has. */
  const titleOf = (x: Tab): string => {
    if (x.kind === 'access') return t('access.tabTitle', { source: x.source });
    if (x.kind !== 'diagram') return x.title;
    const target = sources.find(s => s.name === x.source);
    const siblings = state.tabs.filter(o => o.kind === 'diagram' && o.source === x.source).length;
    if (x.namespace) return t('diagram.tabTitleIn', { source: x.source, scope: x.namespace });
    return siblings > 1 ? t('diagram.tabTitleAll', { source: x.source, things: nouns(t, (target ? termsOf(target).namespace : undefined) ?? 'schema') }) : t('diagram.tabTitle', { source: x.source });
  };
  const describeSource = describing ? sources.find(s => s.name === describing.source) : undefined;
  return (
    <>
      {storageFull && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3 px-3 py-2 rounded-lg bg-warning/10 text-warning border border-warning/30 text-xs">
          <span className="min-w-0 flex-1">{t('dataExplorer.storageFull')}</span>
          <button type="button" className={BUTTON} onClick={() => { clearAllHistory(user.id, apiBase); setStorageFull(false); persist(); }}>{t('saved.historyClearAll')}</button>
          <button type="button" className={BUTTON} onClick={() => setStorageFull(false)}>{t('dataExplorer.storageDismiss')}</button>
        </div>
      )}
      <Workbench
        left={leftPane}
        strip={
          <TabStrip
            state={state}
            onActivate={id => dispatch({ type: 'activate', id })}
            onAdd={addTab}
            onRename={(id, next) => dispatch({ type: 'rename', id, title: next })}
            onClose={id => void requestClose(id)}
            onHelp={() => setSheetOpen(true)}
            titleOf={titleOf}
          />
        }
        editor={editor}
        results={resultsArea}
        body={wholePane ? panel : undefined}
        layout={layout}
        onLayout={changeLayout}
        area={area}
        onArea={setArea}
      />
      {flow.dialogs}
      {closeDialog}
      <ShortcutSheet open={sheetOpen} onClose={() => setSheetOpen(false)} bindings={[...sheetEntries(bindings), ...(diagramTab ? diagramSheet(t) : [])]} title={t('saved.shortcutsTitle')} />
      {describing && describeSource && (
        <ErrorBoundary label={t('tree.actionDescribe')} resetKeys={[describing.object.name]}>
          <DescribePanel source={describeSource} object={describing.object} descriptions={descriptions} onClose={closeDescribe} />
        </ErrorBoundary>
      )}
    </>
  );
}

/** The data explorer: loads the server's sources, then shows the workbench (or why there is none). */
export default function DataExplorerPage() {
  const { t } = useI18n();
  const { fetch, hasPermission } = useConsole();
  const { data: sources, loading, error, refetch, refresh: reload } = useAsync(() => getDataExplorerSources(fetch), [fetch]);
  const list = Array.isArray(sources) ? sources : [];
  // Managing sources needs `data:admin`; the source types say which providers are installed (a failed answer: none)
  const admin = hasPermission('data:admin');
  const { data: typeList } = useAsync(() => (admin ? getSourceTypes(fetch).catch(() => []) : Promise.resolve([])), [fetch, admin]);
  const types = Array.isArray(typeList) ? typeList : [];
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  const [select, setSelect] = useState<string | null>(null);
  // Refresh reloads the sources and makes the page forget what it learned of them (schemas, object details, listed names)
  const [refreshToken, setRefreshToken] = useState(0);
  const refresh = () => {
    setRefreshToken(n => n + 1);
    refetch();
  };
  return (
    <div>
      <PageHeader
        title={t('dataExplorer.title')}
        subtitle={sources ? t('dataExplorer.subtitle', { count: list.length }) : t('dataExplorer.loadingPage')}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {admin && types.length > 0 && <button type="button" onClick={() => setAdding(true)} className={BUTTON}>{t('sources.pickerAdd').replace(/…$/, '')}</button>}
            {admin && <button type="button" onClick={() => setManaging(true)} className={BUTTON}>{t('sources.pickerManage').replace(/…$/, '')}</button>}
            <button onClick={refresh} className={BUTTON}>{t('dataExplorer.refresh')}</button>
          </div>
        )}
      />
      <div className="p-4 sm:p-6 space-y-4">
        {loading && !sources && <ExplorerSkeleton label={t('dataExplorer.loading')} />}
        {error && <ErrorState error={error} onRetry={refetch} />}
        {sources && list.length === 0 && (
          <div role="status" className="max-w-lg p-4 rounded-lg bg-surface border border-border text-sm text-muted space-y-2">
            <p>{t('dataExplorer.noSources')}</p>
            {admin && types.length > 0 ? (
              <>
                <p className="text-xs">{t('sources.emptyInstalled')}</p>
                <button type="button" onClick={() => setAdding(true)} className={BUTTON}>{t('sources.emptyAdd')}</button>
              </>
            ) : (
              <>
                <p className="text-xs">{t('dataExplorer.noSourcesHint')}</p>
                <a href={serverPluginMarketplaceHref('data-explorer')} className="inline-flex text-xs text-primary hover:underline">{t('dataExplorer.noSourcesFind')}</a>
              </>
            )}
          </div>
        )}
        {list.length > 0 && (
          <Explorer
            sources={list}
            refreshToken={refreshToken}
            manage={admin ? { onAdd: types.length > 0 ? () => setAdding(true) : undefined, onManage: () => setManaging(true) } : undefined}
            select={select}
            onSelected={() => setSelect(null)}
          />
        )}
        {adding && <AddSourceDialog types={types} existing={list.map(source => source.name)} onSaved={async name => { await reload(); setSelect(name); }} onClose={() => setAdding(false)} />}
        {managing && <SourcesPanel types={types} existing={list.map(source => source.name)} onChanged={() => reload()} onClose={() => setManaging(false)} />}
      </div>
    </div>
  );
}

