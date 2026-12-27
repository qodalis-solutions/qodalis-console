// Test helpers for the results area: mount a component inside a fake Console, and build result sets and runs.
import type { ReactNode } from 'react';
import { act } from '@testing-library/react';
import { defineExtension } from '@qodalis/console-kit';
import { fakeConsole, mountExtension, type FakeServer } from '@qodalis/console-kit/testing';
import type { DataExplorerCapabilities, DataExplorerResultSet, DataExplorerSource } from '../api';
import type { RunOutcome, RunState } from '../run/useRun';
import { ALL, source } from '../tree/fixtures';
import TestHost from './TestHost';

/** Mounts `node` in a fake Console; `update` shows another node in its place (same mount, so state is kept). */
export async function mountNode(node: ReactNode, options: { server?: FakeServer; language?: string; path?: string } = {}) {
  const state = fakeConsole('data-explorer', {
    server: options.server ?? (() => new Response('{}', { status: 404 })),
    language: options.language,
    path: options.path,
  });
  let show: (node: ReactNode) => void = () => {};
  const onReady = (fn: (node: ReactNode) => void) => { show = fn; };
  const unmount = await mountExtension(defineExtension(() => <TestHost initial={node} onReady={onReady} />), state.context);
  return {
    state,
    unmount,
    update: (next: ReactNode) => act(() => show(next)),
  };
}

export const caps = (over: Partial<DataExplorerCapabilities> = {}): DataExplorerCapabilities => ({ ...ALL, objects: false, describe: false, browse: false, count: false, ...over });
export const relational = (over: Partial<DataExplorerSource> = {}) => source('pg', { dialect: 'postgres', kind: 'relational', capabilities: caps(), ...over });
export const document = () => source('mongo', { language: 'json', kind: 'document', terms: { object: 'collection', field: 'field' }, capabilities: caps() });

export const resultSet = (columns: string[] | null, rows: unknown[][] | Record<string, unknown>[], over: Partial<DataExplorerResultSet> = {}): DataExplorerResultSet => ({
  columns, rows, rowCount: rows.length, truncated: false, executionTime: 7, ...over,
});

export const runOf = (over: Partial<RunState> = {}): RunState => ({
  seq: 1, requestId: 'r1', source: 'pg', request: { mode: 'all', text: 'SELECT 1' }, tabText: 'SELECT 1', tabParameters: '[]', status: 'done',
  startedAt: 0, elapsedMs: 1200, cancel: 'database', ...over,
});

export const rowsRun = (results: DataExplorerResultSet[], messages: string[] = [], over: Partial<RunState> = {}): RunState =>
  runOf({
    outcome: {
      kind: 'rows', messages,
      result: { success: true, source: 'pg', executionTime: 7, columns: results[0]?.columns ?? null, rows: results[0]?.rows ?? [], rowCount: results[0]?.rowCount ?? 0, truncated: false, error: null },
      results,
    },
    ...over,
  });

export const outcomeRun = (outcome: RunOutcome, over: Partial<RunState> = {}): RunState => runOf({ outcome, ...over });

/** Makes `navigator.clipboard.writeText` record what is copied; returns the record and a restore function. */
export function stubClipboard() {
  const copied: string[] = [];
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void copied.push(text) }, configurable: true });
  return { copied, restore: () => void delete (navigator as unknown as { clipboard?: unknown }).clipboard };
}
