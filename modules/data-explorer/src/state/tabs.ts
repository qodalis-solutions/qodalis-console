import { hasContent, ITEM_TYPES, PARAMETER_TYPES, type ParameterRow } from '../parameters';
import { isRecord, readJson, STORAGE_PREFIX, writeJson } from './storage';

export type Tab = {
  id: string;
  title: string;
  kind: 'query' | 'object' | 'diagram' | 'access';
  source: string;
  text: string;
  /** The object an object tab browses. */
  object?: string;
  /** The type and subtype of that object as the tree listed it (`table`, `view`, `hash`), kept so a restored tab shows its badge and starts the right query. */
  objectType?: string;
  objectSubtype?: string;
  /** A diagram tab: the schema or database it is limited to (absent: every one). One diagram tab per source and namespace. */
  namespace?: string;
  /** A diagram tab: the object to select and centre (set by "Show in diagram"; `focusN` counts the requests so a second one for the same object acts again). Not kept across reloads. */
  focus?: string;
  focusN?: number;
  /** The rows of the parameters panel. */
  parameters?: ParameterRow[];
  /** The saved query the tab saves back to. */
  savedId?: string;
  /** The text as it was last run or saved; the tab is dirty while `text` differs. */
  baseline: string;
  /** When the tab last changed (ISO 8601, from the reducer's clock): two windows keep the newer of two copies of a tab. */
  updatedAt?: string;
};

/** `closed`: the ids of the last tabs this window closed, so a merge with what another window stored does not bring them back. */
export type TabsState = { tabs: Tab[]; active: string; closed?: string[] };

export const MAX_CLOSED = 50;

export const MAX_TABS = 20;

export type TabsAction =
  | { type: 'open'; id: string; title: string; source: string; text?: string; baseline?: string; savedId?: string; parameters?: ParameterRow[] }
  | { type: 'openObject'; id: string; title: string; source: string; object: string; objectType?: string; objectSubtype?: string }
  /** The diagram of a source's relations; the tab of that source and namespace is shown (and told to focus `focus`) when it is open already. */
  | { type: 'openDiagram'; id: string; title: string; source: string; namespace?: string; focus?: string }
  /** The schema filter of a diagram tab changed; when another diagram tab of the source has that filter already, that one is shown instead. */
  | { type: 'diagramNamespace'; id: string; namespace?: string; title?: string }
  /** The access (permissions) tab of a source; shown when it is open already. */
  | { type: 'openAccess'; id: string; title: string; source: string }
  /** `fresh` names the empty tab that replaces the last one when it is closed. */
  | { type: 'close'; id: string; fresh: { id: string; title: string } }
  | { type: 'rename'; id: string; title: string }
  | { type: 'setText'; id: string; text: string }
  | { type: 'setParameters'; id: string; parameters: ParameterRow[] }
  | { type: 'setSource'; id: string; source: string }
  | { type: 'activate'; id: string }
  | { type: 'markClean'; id: string }
  /** The tab was saved (as a new saved query or back to its own): it takes the saved query's id and name, and `text` is its new baseline. */
  | { type: 'saved'; id: string; savedId: string; title: string; text: string }
  /** The saved query is gone (deleted): the tabs that saved back to it become plain tabs. */
  | { type: 'unlink'; savedId: string }
  | { type: 'restore'; state: TabsState }
  /** What another window stored: its new tabs and the newer copies of tabs this window is not editing (`mergeTabs`). */
  | { type: 'merge'; stored: TabsState; editing: (id: string) => boolean };

/** A new empty query tab. */
export function emptyTab(id: string, title: string, source: string): Tab {
  return { id, title, kind: 'query', source, text: '', baseline: '' };
}

/** The state of a page that has just opened: one empty query tab. */
export function initialTabs(fresh: { id: string; title: string }, source: string): TabsState {
  return { tabs: [emptyTab(fresh.id, fresh.title, source)], active: fresh.id };
}

/** Whether another tab may be opened (at most 20). `open` and `openObject` return the state unchanged when it is false. */
export function canOpen(state: TabsState): boolean {
  return state.tabs.length < MAX_TABS;
}

/** The tab that already browses this object of this source. */
export function findObjectTab(state: TabsState, source: string, object: string): Tab | undefined {
  return state.tabs.find((t) => t.kind === 'object' && t.source === source && t.object === object);
}

/** The tab that draws the relations of this source (limited to this namespace). */
export function findDiagramTab(state: TabsState, source: string, namespace?: string): Tab | undefined {
  return state.tabs.find((t) => t.kind === 'diagram' && t.source === source && (t.namespace ?? '') === (namespace ?? ''));
}

/** The tab that shows the access of this source. */
export function findAccessTab(state: TabsState, source: string): Tab | undefined {
  return state.tabs.find((t) => t.kind === 'access' && t.source === source);
}

/** The open query tab that saves back to this saved query. */
export function findSavedTab(state: TabsState, savedId: string): Tab | undefined {
  return state.tabs.find((t) => t.kind === 'query' && t.savedId === savedId);
}

/** The title of a new query tab: `make(n)` for the lowest `n` no tab has (the page passes a translated maker, "Query 3"). */
export function nextQueryTitle(tabs: readonly Tab[], make: (n: number) => string): string {
  const used = new Set(tabs.map((t) => t.title));
  let n = 1;
  while (used.has(make(n))) n++;
  return make(n);
}

export function isDirty(tab: Tab): boolean {
  return tab.kind === 'query' && tab.text !== tab.baseline;
}

/** The current time as an ISO string: the reducer's default clock. */
export const isoNow = (): string => new Date().toISOString();

/**
 * Merges two lists of tabs by id: a tab in both takes the copy with the newer `updatedAt` (this window's on a tie, and
 * always for a tab `editing` says is being typed in), a tab only in `stored` is kept unless this window closed it, a tab only
 * here is kept unless `stored` says another window closed it (and it is neither being edited nor the active one).
 */
export function mergeTabs(local: TabsState, stored: TabsState, editing: (id: string) => boolean = () => false): TabsState {
  const storedById = new Map(stored.tabs.map((t) => [t.id, t]));
  const mine = new Set(local.tabs.map((t) => t.id));
  const closedHere = new Set(local.closed ?? []);
  const closedThere = new Set(stored.closed ?? []);
  const tabs: Tab[] = [];
  for (const tab of local.tabs) {
    const other = storedById.get(tab.id);
    if (!other) {
      if (closedThere.has(tab.id) && !editing(tab.id) && tab.id !== local.active) continue;
      tabs.push(tab);
    } else tabs.push(!editing(tab.id) && (other.updatedAt ?? '') > (tab.updatedAt ?? '') ? other : tab);
  }
  for (const tab of stored.tabs) if (!mine.has(tab.id) && !closedHere.has(tab.id)) tabs.push(tab);
  const closed = [...new Set([...(stored.closed ?? []), ...(local.closed ?? [])])].slice(-MAX_CLOSED);
  const kept = tabs.slice(0, MAX_TABS);
  const unchanged = kept.length === local.tabs.length && kept.every((t, i) => t === local.tabs[i]) && closed.length === (local.closed ?? []).length;
  if (unchanged) return local;
  return { tabs: kept, active: kept.some((t) => t.id === local.active) ? local.active : kept[0]?.id ?? local.active, ...(closed.length ? { closed } : {}) };
}

/**
 * The tabs' reducer. `clock` gives the time a change of a tab is stamped with (`updatedAt`); without one tabs are not
 * stamped.
 */
export function tabsReducer(state: TabsState, action: TabsAction, clock?: () => string): TabsState {
  const stamp = (tab: Tab): Tab => (clock ? { ...tab, updatedAt: clock() } : tab);
  const update = (id: string, change: (tab: Tab) => Tab): TabsState => {
    const at = state.tabs.findIndex((t) => t.id === id);
    if (at < 0) return state;
    const next = change(state.tabs[at]);
    return next === state.tabs[at] ? state : { ...state, tabs: state.tabs.map((t, i) => (i === at ? stamp(next) : t)) };
  };
  switch (action.type) {
    case 'open': {
      if (!canOpen(state) || state.tabs.some((t) => t.id === action.id)) return state;
      const text = action.text ?? '';
      const tab: Tab = stamp({
        id: action.id, title: action.title, kind: 'query', source: action.source, text, baseline: action.baseline ?? '',
        ...(action.savedId ? { savedId: action.savedId } : {}),
        ...(action.parameters?.length ? { parameters: action.parameters } : {}),
      });
      return { ...state, tabs: [...state.tabs, tab], active: tab.id };
    }
    case 'openObject': {
      const existing = findObjectTab(state, action.source, action.object);
      if (existing) return state.active === existing.id ? state : { ...state, active: existing.id };
      if (!canOpen(state) || state.tabs.some((t) => t.id === action.id)) return state;
      const tab: Tab = stamp({
        id: action.id, title: action.title, kind: 'object', source: action.source, text: '', object: action.object, baseline: '',
        ...(action.objectType ? { objectType: action.objectType } : {}),
        ...(action.objectSubtype ? { objectSubtype: action.objectSubtype } : {}),
      });
      return { ...state, tabs: [...state.tabs, tab], active: tab.id };
    }
    case 'openDiagram': {
      const existing = findDiagramTab(state, action.source, action.namespace);
      if (existing) {
        const focused = action.focus !== undefined;
        if (!focused) return state.active === existing.id ? state : { ...state, active: existing.id };
        return {
          ...update(existing.id, (t) => ({ ...t, focus: action.focus, focusN: (t.focusN ?? 0) + 1 })),
          active: existing.id,
        };
      }
      if (!canOpen(state) || state.tabs.some((t) => t.id === action.id)) return state;
      const tab: Tab = stamp({
        id: action.id, title: action.title, kind: 'diagram', source: action.source, text: '', baseline: '',
        ...(action.namespace ? { namespace: action.namespace } : {}),
        ...(action.focus !== undefined ? { focus: action.focus, focusN: 1 } : {}),
      });
      return { ...state, tabs: [...state.tabs, tab], active: tab.id };
    }
    case 'diagramNamespace': {
      const mine = state.tabs.find((t) => t.id === action.id);
      if (!mine || mine.kind !== 'diagram' || (mine.namespace ?? '') === (action.namespace ?? '')) return state;
      const other = findDiagramTab(state, mine.source, action.namespace);
      if (other) return state.active === other.id ? state : { ...state, active: other.id };
      return update(action.id, (t) => {
        const { namespace: _gone, focus: _focus, focusN: _n, ...rest } = t;
        void _gone; void _focus; void _n;
        return { ...rest, ...(action.title ? { title: action.title } : {}), ...(action.namespace ? { namespace: action.namespace } : {}) };
      });
    }
    case 'openAccess': {
      const existing = findAccessTab(state, action.source);
      if (existing) return state.active === existing.id ? state : { ...state, active: existing.id };
      if (!canOpen(state) || state.tabs.some((t) => t.id === action.id)) return state;
      const tab: Tab = stamp({ id: action.id, title: action.title, kind: 'access', source: action.source, text: '', baseline: '' });
      return { ...state, tabs: [...state.tabs, tab], active: tab.id };
    }
    case 'close': {
      const index = state.tabs.findIndex((t) => t.id === action.id);
      if (index < 0) return state;
      const closed = [...(state.closed ?? []), action.id].slice(-MAX_CLOSED);
      if (state.tabs.length === 1) {
        const reset = initialTabs(action.fresh, state.tabs[0].source);
        return { tabs: reset.tabs.map(stamp), active: reset.active, closed };
      }
      const tabs = state.tabs.filter((t) => t.id !== action.id);
      if (state.active !== action.id) return { ...state, tabs, closed };
      return { tabs, active: (tabs[index] ?? tabs[index - 1]).id, closed };
    }
    case 'rename': return update(action.id, (t) => (t.title === action.title ? t : { ...t, title: action.title }));
    case 'setText': return update(action.id, (t) => (t.text === action.text ? t : { ...t, text: action.text }));
    case 'setParameters': return update(action.id, (t) => (t.parameters === action.parameters ? t : { ...t, parameters: action.parameters }));
    case 'setSource':
      return update(action.id, (t) => {
        // An object tab without its object has nothing to browse: it becomes a query tab.
        return { id: t.id, title: t.title, kind: 'query', source: action.source, text: t.text, baseline: t.baseline, ...(t.parameters ? { parameters: t.parameters } : {}) };
      });
    case 'activate': return state.tabs.some((t) => t.id === action.id) && state.active !== action.id ? { ...state, active: action.id } : state;
    case 'markClean': return update(action.id, (t) => (t.baseline === t.text ? t : { ...t, baseline: t.text }));
    case 'saved': return update(action.id, (t) => ({ ...t, savedId: action.savedId, title: action.title, baseline: action.text }));
    case 'unlink':
      return state.tabs.some((t) => t.savedId === action.savedId)
        ? { ...state, tabs: state.tabs.map((t) => { if (t.savedId !== action.savedId) return t; const { savedId: _gone, ...rest } = t; void _gone; return stamp(rest); }) }
        : state;
    case 'restore': return action.state;
    case 'merge': return mergeTabs(state, action.stored, action.editing);
  }
}

const key = (userId: string, server: string) => `${STORAGE_PREFIX}tabs.${server}.${userId}`;

function validRow(value: unknown): ParameterRow | undefined {
  if (!isRecord(value)) return undefined;
  const { name, type, value: text, items, itemType, empty } = value;
  if (typeof name !== 'string' || typeof text !== 'string' || !PARAMETER_TYPES.includes(type as ParameterRow['type'])) return undefined;
  if (items !== undefined && !(Array.isArray(items) && items.every((i) => typeof i === 'string'))) return undefined;
  if (itemType !== undefined && !ITEM_TYPES.includes(itemType as never)) return undefined;
  return {
    name, type: type as ParameterRow['type'], value: text,
    ...(items !== undefined ? { items: items as string[] } : {}),
    ...(itemType !== undefined ? { itemType: itemType as ParameterRow['itemType'] } : {}),
    ...(empty === true ? { empty: true } : {}),
  };
}

function validTab(value: unknown): Tab | undefined {
  if (!isRecord(value)) return undefined;
  const { id, title, kind, source, text, object, savedId, baseline, objectType, objectSubtype, parameters, updatedAt, namespace } = value;
  if (typeof id !== 'string' || !id || typeof title !== 'string' || typeof source !== 'string' || typeof text !== 'string' || typeof baseline !== 'string') return undefined;
  if (kind !== 'query' && kind !== 'object' && kind !== 'diagram' && kind !== 'access') return undefined;
  if (object !== undefined && typeof object !== 'string') return undefined;
  if (savedId !== undefined && typeof savedId !== 'string') return undefined;
  if (kind === 'object' && !object) return undefined;
  // The optional fields of a tab stored without them (or with a broken value) are simply left out
  const rows = Array.isArray(parameters) ? parameters.map(validRow).filter((r): r is ParameterRow => !!r && hasContent(r)) : undefined;
  return {
    id, title, kind, source, text, baseline,
    ...(object !== undefined ? { object } : {}),
    ...(savedId !== undefined ? { savedId } : {}),
    ...(typeof objectType === 'string' && objectType ? { objectType } : {}),
    ...(typeof objectSubtype === 'string' && objectSubtype ? { objectSubtype } : {}),
    ...(rows && rows.length ? { parameters: rows } : {}),
    ...(kind === 'diagram' && typeof namespace === 'string' && namespace ? { namespace } : {}),
    ...(typeof updatedAt === 'string' && updatedAt ? { updatedAt } : {}),
  };
}

/** The tabs stored under the key (valid ones only, at most 20, one per id), or undefined when nothing usable is there. */
function readTabs(storageKey: string): TabsState | undefined {
  const stored = readJson(storageKey);
  if (!isRecord(stored) || !Array.isArray(stored.tabs)) return undefined;
  const seen = new Set<string>();
  const tabs: Tab[] = [];
  for (const raw of stored.tabs) {
    const tab = validTab(raw);
    if (tab && !seen.has(tab.id) && tabs.length < MAX_TABS) {
      seen.add(tab.id);
      tabs.push(tab);
    }
  }
  if (!tabs.length) return undefined;
  const closed = Array.isArray(stored.closed) ? stored.closed.filter((id): id is string => typeof id === 'string').slice(-MAX_CLOSED) : [];
  return { tabs, active: typeof stored.active === 'string' && seen.has(stored.active) ? stored.active : tabs[0].id, ...(closed.length ? { closed } : {}) };
}

/**
 * The tabs kept for this user and server. Anything unexpected (corrupt JSON, not an array, tabs missing fields, blocked
 * storage) gives one empty query tab of `defaultSource`; tabs that are valid on their own are kept (at most 20, one per id).
 */
export function loadTabs(userId: string, server: string, defaultSource: string, fresh: { id: string; title: string }): TabsState {
  return readTabs(key(userId, server)) ?? initialTabs(fresh, defaultSource);
}

/** What another window stored (for `merge`), or undefined. */
export function readStoredTabs(userId: string, server: string): TabsState | undefined {
  return readTabs(key(userId, server));
}

/** The storage key of the tabs, to tell a `storage` event of it. */
export const tabsStorageKey = key;

const activeKey = (userId: string, server: string) => `${key(userId, server)}.active`;

/** The tab this window had open (kept per window, in session storage), if it is one of `tabs`. */
export function loadWindowActive(userId: string, server: string, tabs: readonly Tab[]): string | undefined {
  try {
    const id = sessionStorage.getItem(activeKey(userId, server));
    return id && tabs.some((t) => t.id === id) ? id : undefined;
  } catch {
    return undefined;
  }
}

/** Keeps this window's active tab; never throws. */
export function saveWindowActive(userId: string, server: string, id: string): void {
  try {
    sessionStorage.setItem(activeKey(userId, server), id);
  } catch {
    // not kept
  }
}

/**
 * Keeps the tabs (never the results), merged with what is stored now so another window's tabs and newer text are not
 * overwritten (`mergeTabs`). The active tab is stored as the one last used, a hint for a window that has none of its own.
 * Never throws; false when the browser refused the write (storage full or blocked).
 */
export function saveTabs(userId: string, server: string, state: TabsState, editing?: (id: string) => boolean): boolean {
  const stored = readTabs(key(userId, server));
  const merged = stored ? mergeTabs(state, stored, editing) : state;
  const tabs = merged.tabs.slice(0, MAX_TABS).map(validTab).filter((t): t is Tab => !!t);
  return writeJson(key(userId, server), { tabs, active: merged.active, ...(merged.closed?.length ? { closed: merged.closed } : {}) });
}
