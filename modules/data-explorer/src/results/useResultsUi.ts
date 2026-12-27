import { useCallback, useState } from 'react';
import type { ChartChoice } from './chart';

export type ResultsView = 'results' | 'messages' | 'plan' | 'chart';

/** What the results area remembers per query tab, in memory: the open view and result set, column widths, the chart's choices. */
export interface TabResultsUi {
  view?: ResultsView;
  /** The open result set (an index). */
  set?: number;
  /** Column widths by result set (an index), then by column key. */
  widths?: Record<string, Record<string, number>>;
  /** The chart's choices by result set. */
  chart?: Record<string, ChartChoice>;
}

/** The results area's per-tab memory, held by the page so it survives switching tabs. */
export function useResultsUi() {
  const [ui, setUi] = useState<Record<string, TabResultsUi>>({});
  const patch = useCallback((tabId: string, change: Partial<TabResultsUi>) => {
    setUi(prev => ({ ...prev, [tabId]: { ...prev[tabId], ...change } }));
  }, []);
  const forget = useCallback((tabId: string) => {
    setUi(prev => {
      if (!(tabId in prev)) return prev;
      const rest = { ...prev };
      delete rest[tabId];
      return rest;
    });
  }, []);
  return { ui, patch, forget };
}
