// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CodeEditorProps } from '@qodalis/console-kit';
import { PlainCodeEditor, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { DataExplorerCapabilities, DataExplorerSource } from '../api';
import extension from '../index';
import { loadHistory } from '../state/history';
import { loadTabs } from '../state/tabs';
import { MAX_HELD_ROWS, trimRuns, type TabRunState } from './useRun';
import { ALL, source } from '../tree/fixtures';

// CodeMirror is covered by the kit's tests; here the editor is a text area that records its props
const editorProps: CodeEditorProps[] = [];
vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => {
    editorProps.push(props);
    return <PlainCodeEditor {...props} />;
  },
}));

const CAPS: DataExplorerCapabilities = { ...ALL, objects: false, describe: false, browse: false, count: false, cancel: 'database', parameters: true, multipleResults: true };
const WRITABLE = source('pg', { dialect: 'postgres', readOnly: false, kind: 'relational', capabilities: CAPS });
const READ_ONLY = source('ro', { dialect: 'postgres', readOnly: true, kind: 'relational', capabilities: CAPS });
const WAITS = source('web', { dialect: 'postgres', readOnly: false, kind: 'relational', capabilities: { ...CAPS, cancel: 'request' } });
// What a server from before the workbench sends: no capabilities, kind or terms
const OLD = source('old', { readOnly: false });

type Body = { source: string; query: string; requestId?: string; confirmWrites?: boolean; confirmed?: boolean; confirmationToken?: string; parameters?: Record<string, unknown>; parameterTypes?: Record<string, string> };
type Handler = (body: Body, init?: RequestInit) => Response | Promise<Response>;

const rows = (query: string) => json({ success: true, source: 'pg', executionTime: 1, columns: ['q'], rows: [[query]], rowCount: 1, truncated: false, error: null });
const abortable = (init: RequestInit | undefined, until: Promise<Response>) =>
  new Promise<Response>((resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    until.then(resolve, reject);
  });
const deferred = () => {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>(r => { resolve = r; });
  return { promise, resolve };
};

let sources: DataExplorerSource[];
let execute: Handler;
let cancelAnswer: () => Response;
let explainAnswer: (body: { query: string }) => Response;
let objectsAnswer: () => unknown;
let describeAnswer: (name: string) => unknown;
let state: ReturnType<typeof fakeConsole>;
let unmount: (() => void) | undefined;

async function mount(path = '/') {
  state = fakeConsole('data-explorer', {
    path,
    server: (p, init) => {
      const url = new URL(p, 'http://server');
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url.pathname.endsWith('/data-explorer/sources')) return json(sources);
      if (url.pathname.endsWith('/data-explorer/execute')) return execute(body as unknown as Body, init);
      if (url.pathname.endsWith('/data-explorer/cancel')) return cancelAnswer();
      if (url.pathname.endsWith('/data-explorer/explain')) return explainAnswer(body as { query: string });
      if (url.pathname.endsWith('/objects/describe')) return json(describeAnswer(url.searchParams.get('object') ?? ''));
      if (url.pathname.endsWith('/data-explorer/objects')) return json(objectsAnswer());
      return json({ error: 'not found' }, 404);
    },
  });
  unmount = await mountExtension(extension, state.context);
  await screen.findByRole('tablist', { name: 'Query tabs' });
}
const remount = async () => {
  act(() => unmount?.());
  unmount = undefined;
  await mount();
};

const editor = () => screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(editor(), { target: { value: text } });
const select = (from: number, to: number) => {
  editor().setSelectionRange(from, to);
  fireEvent.select(editor());
};
const ctrlEnter = (shift = false) => fireEvent.keyDown(editor(), { key: 'Enter', ctrlKey: true, shiftKey: shift });
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const requests = (suffix: string) => state.state.requests.filter(r => new URL(r.path, 'http://server').pathname.endsWith(suffix));
const executed = () => requests('/data-explorer/execute').map(r => r.body as Body);
const flush = (ms = 0) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const addTab = () => fireEvent.click(button('New tab'));

beforeEach(() => {
  localStorage.clear();
  editorProps.length = 0;
  sources = [WRITABLE];
  execute = body => rows(body.query);
  cancelAnswer = () => new Response(null, { status: 204 });
  explainAnswer = () => json({ source: 'pg', format: 'text', text: 'Seq Scan on users', raw: {} });
  objectsAnswer = () => ({ source: 'x', items: [], total: 0 });
  describeAnswer = () => ({});
});
afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  document.body.innerHTML = '';
});

describe('running', () => {
  it('Ctrl+Enter runs the selection when there is one, else everything', async () => {
    await mount();
    type('SELECT 1; SELECT 2');
    select(0, 8);
    expect(button('Run selection')).toBeTruthy();
    ctrlEnter();
    await waitFor(() => expect(executed()).toHaveLength(1));
    expect(executed()[0].query).toBe('SELECT 1');

    await screen.findByText('1 row');
    select(3, 3);
    expect(button('Run')).toBeTruthy();
    ctrlEnter();
    await waitFor(() => expect(executed()).toHaveLength(2));
    expect(executed()[1].query).toBe('SELECT 1; SELECT 2');
  });

  it('the Run button runs the selection too', async () => {
    await mount();
    type('SELECT 1; SELECT 2');
    select(10, 18);
    fireEvent.click(button('Run selection'));
    await waitFor(() => expect(executed()).toHaveLength(1));
    expect(executed()[0].query).toBe('SELECT 2');
  });

  it('Ctrl+Shift+Enter runs the statement under the cursor', async () => {
    await mount();
    const text = 'SELECT 1;\nSELECT 2;\nSELECT 3';
    type(text);
    select(text.indexOf('2'), text.indexOf('2'));
    ctrlEnter(true);
    await waitFor(() => expect(executed()).toHaveLength(1));
    expect(executed()[0].query).toBe('SELECT 2');
    expect(await screen.findByText('SELECT 2', { selector: '[role="gridcell"] span' })).toBeTruthy();
  });

  it('sends a request id, and confirmWrites on a writable source only', async () => {
    sources = [WRITABLE, READ_ONLY];
    await mount();
    type('SELECT 1');
    ctrlEnter();
    await waitFor(() => expect(executed()).toHaveLength(1));
    expect(executed()[0].confirmWrites).toBe(true);
    expect(executed()[0].requestId).toMatch(/\S{8,}/);
    expect(executed()[0].confirmed).toBeUndefined();

    fireEvent.click(screen.getByRole('combobox', { name: 'Source' }));
    fireEvent.click(screen.getByRole('option', { name: /ro/ }));
    ctrlEnter();
    await waitFor(() => expect(executed()).toHaveLength(2));
    expect(executed()[1].source).toBe('ro');
    expect(executed()[1]).not.toHaveProperty('confirmWrites');
  });

  it('works against an older server: no capabilities, Stop waiting, no Explain', async () => {
    sources = [OLD];
    const slow = deferred();
    execute = (_body, init) => abortable(init, slow.promise);
    await mount();
    expect(screen.queryByRole('button', { name: 'Explain' })).toBeNull();
    type('SELECT 1');
    ctrlEnter();
    await waitFor(() => expect(executed()).toHaveLength(1));
    fireEvent.click(button('Stop waiting'));
    expect(await screen.findByText('Stopped waiting. The query may still be running on the source.')).toBeTruthy();
    expect(requests('/data-explorer/cancel')).toHaveLength(1);
  });

  it('ignores a second Run while the first is running (one request)', async () => {
    const slow = deferred();
    execute = (_body, init) => abortable(init, slow.promise);
    await mount();
    type('SELECT 1');
    fireEvent.click(button('Run'));
    ctrlEnter();
    ctrlEnter(true);
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
    await flush(20);
    expect(executed()).toHaveLength(1);
    await act(async () => slow.resolve(rows('SELECT 1')));
    expect(await screen.findByText('1 row')).toBeTruthy();
  });

  it('marks the tab clean after the whole text ran, not after a selection, and writes the history', async () => {
    await mount();
    type('SELECT 1; SELECT 2');
    select(0, 8);
    ctrlEnter();
    await screen.findByText('1 row');
    expect(screen.getByRole('tab', { name: /Query 1/ }).textContent).toContain('Unsaved changes');
    select(0, 0);
    ctrlEnter();
    await waitFor(() => expect(executed()).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole('tab', { name: /Query 1/ }).textContent).not.toContain('Unsaved changes'));
    const history = loadHistory('1', '', 'pg');
    expect(history.map(h => [h.text, h.outcome, h.rows])).toEqual([['SELECT 1; SELECT 2', 'ok', 1], ['SELECT 1', 'ok', 1]]);
  });

  it('shows the elapsed time with one decimal while it runs', async () => {
    const slow = deferred();
    execute = (_body, init) => abortable(init, slow.promise);
    await mount();
    type('SELECT 1');
    fireEvent.click(button('Run'));
    await flush(250);
    expect(screen.getByRole('timer').textContent).toMatch(/^\d+\.\d s$/);
    expect(Number.parseFloat(screen.getByRole('timer').textContent ?? '0')).toBeGreaterThan(0.1);
    await act(async () => slow.resolve(rows('x')));
  });
});

describe('cancelling', () => {
  it('aborts the request, calls /cancel with the same id and says Cancelled (database)', async () => {
    let signal: AbortSignal | undefined;
    const slow = deferred();
    execute = (_body, init) => { signal = init?.signal ?? undefined; return abortable(init, slow.promise); };
    await mount();
    type('SELECT pg_sleep(60)');
    fireEvent.click(button('Run'));
    await waitFor(() => expect(executed()).toHaveLength(1));
    fireEvent.click(button('Cancel'));
    expect(signal?.aborted).toBe(true);
    expect(await screen.findByText('Cancelled')).toBeTruthy();
    expect(button('Run')).toBeTruthy();
    expect(requests('/data-explorer/cancel')).toHaveLength(1);
    expect(requests('/data-explorer/cancel')[0].body).toEqual({ requestId: executed()[0].requestId });
    expect(loadHistory('1', '', 'pg')[0].outcome).toBe('cancelled');
  });

  it('a run that is going keeps its Cancel after the tab\'s source changes (Run is not silently ignored), and the answer still lands on its own source', async () => {
    sources = [WRITABLE, READ_ONLY];
    const slow = deferred();
    execute = (body, init) => (body.query === 'SELECT slow' ? abortable(init, slow.promise) : rows(body.query));
    await mount();
    type('SELECT slow');
    fireEvent.click(button('Run'));
    await waitFor(() => expect(executed()).toHaveLength(1));
    fireEvent.click(screen.getByRole('combobox', { name: 'Source' }));
    fireEvent.click(screen.getByRole('option', { name: /ro/ }));
    // Another source is shown, the query is still running on the first: the bar says so and can stop it
    expect(button('Cancel')).toBeTruthy();
    ctrlEnter();
    expect(executed()).toHaveLength(1);
    fireEvent.click(button('Cancel'));
    expect(requests('/data-explorer/cancel')).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull());
    ctrlEnter();
    await waitFor(() => expect(executed()).toHaveLength(2));
    expect(executed()[1]).toMatchObject({ source: 'ro' });
  });

  it('says "Stop waiting" and "Stopped waiting…" when the source can only stop the request', async () => {
    sources = [WAITS];
    const slow = deferred();
    execute = (_body, init) => abortable(init, slow.promise);
    await mount();
    type('SELECT 1');
    fireEvent.click(button('Run'));
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    fireEvent.click(button('Stop waiting'));
    expect(await screen.findByText('Stopped waiting. The query may still be running on the source.')).toBeTruthy();
    expect(screen.queryByText('Cancelled')).toBeNull();
  });

  it('a /cancel answer of 404 shows no error', async () => {
    cancelAnswer = () => json({ error: 'unknown request' }, 404);
    const slow = deferred();
    execute = (_body, init) => abortable(init, slow.promise);
    await mount();
    type('SELECT 1');
    fireEvent.click(button('Run'));
    fireEvent.click(button('Cancel'));
    await flush(20);
    expect(requests('/data-explorer/cancel')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(state.state.notices).toEqual([]);
    expect(screen.getByText('Cancelled')).toBeTruthy();
  });

  it('the answer of a cancelled run arriving later changes nothing', async () => {
    const first = deferred();
    execute = body => (body.query === 'first' ? first.promise : rows(body.query));
    await mount();
    type('first');
    fireEvent.click(button('Run'));
    fireEvent.click(button('Cancel'));
    await screen.findByText('Cancelled');
    await act(async () => first.resolve(rows('first')));
    await flush(20);
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(screen.queryByText('first', { selector: '[role="gridcell"] span' })).toBeNull();
    // Still dirty: nothing marked the tab clean
    expect(screen.getByRole('tab', { name: /Query 1/ }).textContent).toContain('Unsaved changes');
  });

  it('a slow first run answered after a second run does not replace the second result', async () => {
    const first = deferred();
    execute = body => (body.query === 'first' ? first.promise : rows(body.query));
    await mount();
    type('first');
    fireEvent.click(button('Run'));
    fireEvent.click(button('Cancel'));
    type('second');
    fireEvent.click(button('Run'));
    expect(await screen.findByText('second', { selector: '[role="gridcell"] span' })).toBeTruthy();
    await act(async () => first.resolve(rows('first')));
    await flush(20);
    expect(screen.getByText('second', { selector: '[role="gridcell"] span' })).toBeTruthy();
    expect(screen.queryByText('first', { selector: '[role="gridcell"] span' })).toBeNull();
  });

  it('a late failure of a cancelled run shows no error either', async () => {
    const first = deferred();
    execute = (_body, init) => abortable(init, first.promise);
    await mount();
    type('first');
    fireEvent.click(button('Run'));
    fireEvent.click(button('Cancel'));
    await act(async () => first.resolve(json({ success: false, source: 'pg', error: 'boom', executionTime: 1, columns: null, rows: [], rowCount: 0, truncated: false })));
    await flush(20);
    expect(screen.queryByText('boom')).toBeNull();
    expect(screen.getByText('Cancelled')).toBeTruthy();
  });

  it('two tabs run at the same time, each on its own', async () => {
    const one = deferred();
    const two = deferred();
    execute = body => (body.query === 'one' ? one.promise : two.promise);
    await mount();
    type('one');
    fireEvent.click(button('Run'));
    addTab();
    type('two');
    fireEvent.click(button('Run'));
    await waitFor(() => expect(executed()).toHaveLength(2));
    // Both are running: the second tab can be cancelled without touching the first
    fireEvent.click(button('Cancel'));
    expect(await screen.findByText('Cancelled')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Query 1/ }));
    expect(button('Cancel')).toBeTruthy();
    await act(async () => one.resolve(rows('one')));
    expect(await screen.findByText('one', { selector: '[role="gridcell"] span' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Query 2/ }));
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(requests('/data-explorer/cancel')).toHaveLength(1);
    expect(requests('/data-explorer/cancel')[0].body).toEqual({ requestId: executed()[1].requestId });
    expect(executed()[0].requestId).not.toBe(executed()[1].requestId);
  });

  it('a run goes on while another tab is shown, and its answer is there when you come back', async () => {
    const one = deferred();
    execute = body => (body.query === 'one' ? one.promise : rows(body.query));
    await mount();
    type('one');
    fireEvent.click(button('Run'));
    addTab();
    expect(button('Run').disabled).toBe(true);
    await act(async () => one.resolve(rows('one')));
    fireEvent.click(screen.getByRole('tab', { name: /Query 1/ }));
    expect(await screen.findByText('one', { selector: '[role="gridcell"] span' })).toBeTruthy();
  });
});

describe('writes', () => {
  const asks = (body: Body) => json({
    success: false, source: 'pg', error: 'This will change data', errorCode: 'confirmation_required', executionTime: 0, columns: null, rows: [], rowCount: 0, truncated: false,
    confirmation: {
      statements: [
        { statement: 'DELETE FROM users WHERE active = false', kind: 'delete', object: 'users', estimatedRows: 40 },
        { statement: 'ALTER TABLE users ADD x int', kind: 'ddl' },
        { statement: body.query.includes('VACUUM') ? 'VACUUM' : 'CALL f()', kind: 'whatever' },
      ],
    },
  });

  it('writes the estimate with the grouping of the Console\'s language (about 1,200 rows)', async () => {
    execute = () => json({
      success: false, source: 'pg', error: 'This will change data', errorCode: 'confirmation_required', executionTime: 0, columns: null, rows: [], rowCount: 0, truncated: false,
      confirmation: { statements: [{ statement: 'DELETE FROM users', kind: 'delete', object: 'users', estimatedRows: 1200 }] },
    });
    await mount();
    type('DELETE FROM users');
    fireEvent.click(button('Run'));
    const block = await screen.findByRole('alert', { name: 'This will change data' });
    expect(within(block).getByText('about 1,200 rows')).toBeTruthy();
  });

  it('shows the statements and the estimate; Run anyway sends the same request with confirmed', async () => {
    execute = body => (body.confirmed ? rows('done') : asks(body));
    await mount();
    type('DELETE FROM users WHERE active = false');
    fireEvent.click(button('Run'));
    const block = await screen.findByRole('alert', { name: 'This will change data' });
    expect(within(block).getByText('Delete')).toBeTruthy();
    expect(within(block).getByText('on users')).toBeTruthy();
    expect(within(block).getByText('about 40 rows')).toBeTruthy();
    expect(within(block).getByText('DELETE FROM users WHERE active = false')).toBeTruthy();
    expect(within(block).getByText('Schema change')).toBeTruthy();
    expect(within(block).getByText('Other')).toBeTruthy();
    expect(within(block).getAllByText('rows affected: unknown')).toHaveLength(2);
    expect(executed()).toHaveLength(1);
    // The question takes the focus (a keyboard user is not left in the editor)
    expect(document.activeElement).toBe(within(block).getByRole('heading', { name: 'This will change data' }));

    fireEvent.click(within(block).getByRole('button', { name: 'Run anyway' }));
    expect(await screen.findByText('done', { selector: '[role="gridcell"] span' })).toBeTruthy();
    expect(executed()).toHaveLength(2);
    expect(executed()[1]).toMatchObject({ query: 'DELETE FROM users WHERE active = false', confirmed: true, confirmWrites: true });
    expect(screen.queryByRole('alert', { name: 'This will change data' })).toBeNull();
    // The question is not a run: only the answer is in the history
    expect(loadHistory('1', '', 'pg').map(h => h.outcome)).toEqual(['ok']);
  });

  it('Run anyway on a selection sends the selection again', async () => {
    execute = body => (body.confirmed ? rows('done') : asks(body));
    await mount();
    type('SELECT 1; DELETE FROM users');
    select(10, 27);
    fireEvent.click(button('Run selection'));
    const block = await screen.findByRole('alert', { name: 'This will change data' });
    fireEvent.click(within(block).getByRole('button', { name: 'Run anyway' }));
    await waitFor(() => expect(executed()).toHaveLength(2));
    expect(executed()[1]).toMatchObject({ query: 'DELETE FROM users', confirmed: true });
  });

  it('Cancel on the question runs nothing', async () => {
    execute = asks;
    await mount();
    type('DELETE FROM users');
    fireEvent.click(button('Run'));
    const block = await screen.findByRole('alert', { name: 'This will change data' });
    fireEvent.click(within(block).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alert', { name: 'This will change data' })).toBeNull();
    expect(executed()).toHaveLength(1);
  });

  it('editing the text withdraws the question', async () => {
    execute = asks;
    await mount();
    type('DELETE FROM users');
    fireEvent.click(button('Run'));
    await screen.findByRole('alert', { name: 'This will change data' });
    type('DELETE FROM users WHERE id = 1');
    expect(screen.queryByRole('alert', { name: 'This will change data' })).toBeNull();
    expect(screen.getByText('Run a query to see its result here.')).toBeTruthy();
  });

  it('withdraws the question when the text changed while the server was answering', async () => {
    const slow = deferred();
    execute = (_body, init) => abortable(init, slow.promise);
    await mount();
    type('DELETE FROM users');
    fireEvent.click(button('Run'));
    type('DELETE FROM users WHERE id = 1');
    await act(async () => slow.resolve(asks({ source: 'pg', query: 'x' })));
    await flush(20);
    expect(screen.queryByRole('alert', { name: 'This will change data' })).toBeNull();
  });
});

describe('the question about a write keeps what it was asked about', () => {
  const asks = (body: Body) => json({
    success: false, source: 'pg', error: 'This will change data', errorCode: 'confirmation_required', executionTime: 0, columns: null, rows: [], rowCount: 0, truncated: false,
    confirmation: { statements: [{ statement: body.query, kind: 'delete', object: 'users', estimatedRows: 3 }] },
  });
  const withOwner = async (value: string) => {
    type('DELETE FROM users WHERE owner = @owner');
    { const b = screen.getByRole('button', { name: /Parameters/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); }
    fireEvent.change(screen.getByLabelText('owner'), { target: { value } });
  };

  it('Run anyway sends the parameters of the question, with confirmed', async () => {
    execute = body => (body.confirmed ? rows('done') : asks(body));
    await mount();
    await withOwner('ann');
    fireEvent.click(button('Run'));
    const block = await screen.findByRole('alert', { name: 'This will change data' });
    fireEvent.click(within(block).getByRole('button', { name: 'Run anyway' }));
    await waitFor(() => expect(executed()).toHaveLength(2));
    expect(executed()[1]).toMatchObject({ query: 'DELETE FROM users WHERE owner = @owner', parameters: { owner: 'ann' }, confirmed: true });
  });

  it('changing a parameter withdraws the question (the estimate was for other rows), so Run anyway can never send other values', async () => {
    execute = body => (body.confirmed ? rows('done') : asks(body));
    await mount();
    await withOwner('ann');
    fireEvent.click(button('Run'));
    await screen.findByRole('alert', { name: 'This will change data' });
    fireEvent.change(screen.getByLabelText('owner'), { target: { value: 'bob' } });
    expect(screen.queryByRole('alert', { name: 'This will change data' })).toBeNull();
    expect(executed()).toHaveLength(1);
  });

  it('withdraws the question when a parameter changed while the server was answering', async () => {
    const slow = deferred();
    execute = (_body, init) => abortable(init, slow.promise);
    await mount();
    await withOwner('ann');
    fireEvent.click(button('Run'));
    fireEvent.change(screen.getByLabelText('owner'), { target: { value: 'bob' } });
    await act(async () => slow.resolve(asks({ source: 'pg', query: 'x' })));
    await flush(20);
    expect(screen.queryByRole('alert', { name: 'This will change data' })).toBeNull();
  });

  it('Export is not offered for the result of a confirmed write (it would run the write again), but is for a plain read', async () => {
    sources = [source('pg', { dialect: 'postgres', readOnly: false, kind: 'relational', capabilities: { ...CAPS, export: true } })];
    execute = body => (body.confirmed ? rows('inserted') : body.query.startsWith('INSERT') ? asks(body) : rows('read'));
    await mount();
    type('INSERT INTO t(x) VALUES (1) RETURNING *');
    fireEvent.click(button('Run'));
    const block = await screen.findByRole('alert', { name: 'This will change data' });
    fireEvent.click(within(block).getByRole('button', { name: 'Run anyway' }));
    await screen.findByText('inserted', { selector: '[role="gridcell"] span' });
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
    type('SELECT 1');
    fireEvent.click(button('Run'));
    await screen.findByText('read', { selector: '[role="gridcell"] span' });
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
  });
});

describe('enforced write confirmation (tokens)', () => {
  const asksWith = (token: string | undefined) => (body: Body) => json({
    success: false, source: 'pg', error: 'This will change data', errorCode: 'confirmation_required', executionTime: 0, columns: null, rows: [], rowCount: 0, truncated: false,
    confirmation: { statements: [{ statement: body.query, kind: 'delete', object: 'users', estimatedRows: 3 }], ...(token ? { token } : {}) },
  });
  const withOwner = async (value: string) => {
    type('DELETE FROM users WHERE owner = @owner');
    { const b = screen.getByRole('button', { name: /Parameters/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); }
    fireEvent.change(screen.getByLabelText('owner'), { target: { value } });
  };
  const runAnyway = async () => fireEvent.click(within(await screen.findByRole('alert', { name: 'This will change data' })).getByRole('button', { name: 'Run anyway' }));

  it('Run anyway sends the token of the question with the identical request, and never confirmed', async () => {
    execute = body => (body.confirmationToken === 'tok-1' ? rows('done') : asksWith('tok-1')(body));
    await mount();
    await withOwner('ann');
    fireEvent.click(button('Run'));
    await runAnyway();
    await screen.findByText('done', { selector: '[role="gridcell"] span' });
    const [first, second] = executed();
    expect(first.confirmationToken).toBeUndefined();
    expect(first.confirmed).toBeUndefined();
    expect(second.confirmed).toBeUndefined();
    expect(second).toMatchObject({ source: first.source, query: first.query, parameters: { owner: 'ann' }, parameterTypes: { owner: 'text' }, confirmationToken: 'tok-1' });
    expect(second.parameters).toEqual(first.parameters);
    expect(second.parameterTypes).toEqual(first.parameterTypes);
  });

  it('a token that expired or was refused (the answer is a question again) shows the fresh question with a line saying so, and sends the fresh token', async () => {
    execute = body => (body.confirmationToken === 'tok-2' ? rows('done') : asksWith(body.confirmationToken ? 'tok-2' : 'tok-1')(body));
    await mount();
    type('DELETE FROM users');
    fireEvent.click(button('Run'));
    expect(screen.queryByText(/earlier confirmation expired/)).toBeNull();
    await runAnyway();
    expect(await screen.findByText(/earlier confirmation expired/)).toBeTruthy();
    expect(screen.queryByText(/expired/i, { selector: '[role="alert"] [role="alert"]' })).toBeNull();
    expect(executed()[1].confirmationToken).toBe('tok-1');
    await runAnyway();
    await screen.findByText('done', { selector: '[role="gridcell"] span' });
    expect(executed()).toHaveLength(3);
    expect(executed()[2]).toMatchObject({ query: 'DELETE FROM users', confirmationToken: 'tok-2' });
    expect(executed()[2].confirmed).toBeUndefined();
  });

  it('changing the text withdraws the question and discards the token: the next Run asks first, without it', async () => {
    execute = body => (body.confirmationToken ? rows('done') : asksWith('tok-1')(body));
    await mount();
    type('DELETE FROM users');
    fireEvent.click(button('Run'));
    await screen.findByRole('alert', { name: 'This will change data' });
    type('DELETE FROM orders');
    expect(screen.queryByRole('alert', { name: 'This will change data' })).toBeNull();
    fireEvent.click(button('Run'));
    await screen.findByRole('alert', { name: 'This will change data' });
    expect(executed()).toHaveLength(2);
    expect(executed()[1]).toMatchObject({ query: 'DELETE FROM orders' });
    expect(executed()[1].confirmationToken).toBeUndefined();
  });

  it('a server that sends no token (released before enforced confirmation) is answered with confirmed: true and no token', async () => {
    execute = body => (body.confirmed ? rows('done') : asksWith(undefined)(body));
    await mount();
    type('DELETE FROM users');
    fireEvent.click(button('Run'));
    await runAnyway();
    await screen.findByText('done', { selector: '[role="gridcell"] span' });
    expect(executed()[1]).toMatchObject({ query: 'DELETE FROM users', confirmed: true });
    expect(executed()[1].confirmationToken).toBeUndefined();
  });

  it('a number a double cannot hold travels as a string with its type, and the confirmation sends both again', async () => {
    execute = body => (body.confirmationToken ? rows('done') : asksWith('tok-1')(body));
    await mount();
    await withOwner('9007199254740993');
    fireEvent.click(button('Run'));
    await runAnyway();
    await screen.findByText('done', { selector: '[role="gridcell"] span' });
    for (const call of executed()) expect(call).toMatchObject({ parameters: { owner: '9007199254740993' }, parameterTypes: { owner: 'integer' } });
  });

  it('invalid_parameter: the field of the named parameter is focused and shows the message', async () => {
    execute = () => json({ success: false, source: 'pg', error: 'Invalid parameter @owner: not a valid integer', errorCode: 'invalid_parameter', executionTime: 0, columns: null, rows: [], rowCount: 0, truncated: false });
    await mount();
    await withOwner('12');
    fireEvent.click(button('Run'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('owner')));
    const field = screen.getByLabelText('owner');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const described = document.getElementById(field.getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toBe('Invalid parameter @owner: not a valid integer');
    // the message goes away when the value changes
    fireEvent.change(field, { target: { value: '13' } });
    expect(screen.getByLabelText('owner').getAttribute('aria-invalid')).toBeNull();
  });
});

describe('what the tabs hold', () => {
  const held = (n: number, startedAt: number): TabRunState => ({
    run: {
      seq: 1, requestId: 'r', source: 'pg', request: { mode: 'all', text: 'x' }, tabText: 'x', tabParameters: '[]', status: 'done', startedAt, elapsedMs: 1, cancel: 'database',
      outcome: { kind: 'rows', messages: [], result: { success: true, source: 'pg', executionTime: 1, columns: ['a'], rows: [], rowCount: 0, truncated: false, error: null }, results: [{ columns: ['a'], rows: Array.from({ length: n }, (_, i) => [i]), rowCount: n, truncated: false, executionTime: 1 }] },
    },
    plan: { status: 'failed', message: 'x' },
  });

  it('drops the results of the oldest tabs beyond the budget, never the ones kept, and keeps their plan', () => {
    const half = MAX_HELD_ROWS * 0.4;
    const runs = { a: held(half, 1), b: held(half, 2), c: held(half, 3) };
    const out = trimRuns(runs, new Set(['c']));
    expect(out.a.run).toBeUndefined();
    expect(out.a.plan).toBeDefined();
    expect(out.b.run).toBeDefined();
    expect(out.c.run).toBeDefined();
    // The kept tab stays even when it alone is over the budget
    const alone = trimRuns({ a: held(MAX_HELD_ROWS + 5, 1), b: held(10, 2) }, new Set(['a']));
    expect(alone.a.run).toBeDefined();
    expect(alone.b.run).toBeUndefined();
  });
  it('changes nothing within the budget', () => {
    const runs = { a: held(10, 1), b: held(10, 2) };
    expect(trimRuns(runs, new Set())).toBe(runs);
  });
});

describe('parameters by capability, not by language', () => {
  it('a source that has the parameters capability finds the @names of any language; one that has not, of SQL too', async () => {
    sources = [source('web', { language: 'elasticsearch', readOnly: true, capabilities: { ...CAPS, parameters: true } })];
    await mount();
    type('GET /x/_search?q=@who');
    expect(screen.getByRole('button', { name: /Parameters/ })).toBeTruthy();
    { const b = screen.getByRole('button', { name: /Parameters/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); }
    expect(await screen.findByRole('button', { name: 'Select @who in the query' })).toBeTruthy();

    act(() => unmount?.());
    localStorage.clear();
    sources = [source('pg', { dialect: 'postgres', readOnly: true, kind: 'relational', capabilities: { ...CAPS, parameters: false } })];
    await mount();
    type('SELECT @a');
    await flush(350);
    expect(loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs[0].parameters).toBeUndefined();
    fireEvent.click(button('Run'));
    await waitFor(() => expect(executed()).toHaveLength(1));
    expect(executed()[0].parameters).toBeUndefined();
  });
});

describe('an older server that does not confirm writes', () => {
  it('says so on a writable source without capabilities, and not on a read-only or a newer one', async () => {
    sources = [OLD];
    await mount();
    expect(screen.getByText('This server does not ask before a write: what you run here runs as it is.')).toBeTruthy();
    act(() => unmount?.());
    sources = [WRITABLE];
    await mount();
    expect(screen.queryByText(/does not ask before a write/)).toBeNull();
  });
});

describe('refusals and failures', () => {
  const refuse = (errorCode: string, error: string) => json({ success: false, source: 'pg', error, errorCode, executionTime: 1, columns: null, rows: [], rowCount: 0, truncated: false });

  it('shows the new refusals with their own texts and the server message', async () => {
    const cases: [string, string, string][] = [
      ['timeout', 'The query timed out', 'canceling statement due to statement timeout'],
      ['single_statement', 'One statement at a time', 'only one statement'],
      ['not_supported', 'Not supported', 'no batch here'],
      ['unknown_object', 'Unknown object', 'relation nope does not exist'],
      ['duplicate_request', 'Already running', 'request id in use'],
    ];
    await mount();
    type('SELECT 1');
    for (const [code, title, message] of cases) {
      execute = () => refuse(code, message);
      fireEvent.click(button('Run'));
      expect(await screen.findByText(title)).toBeTruthy();
      expect(screen.getByText(message)).toBeTruthy();
    }
  });

  it('shows a failure, and a refusal the page already knew', async () => {
    await mount();
    type('SELECT 1');
    execute = () => refuse('read_only', 'nope');
    fireEvent.click(button('Run'));
    expect(await screen.findByText('This source is read-only')).toBeTruthy();
    execute = () => json({ success: false, source: 'pg', error: 'syntax error at "FROM"', executionTime: 1, columns: null, rows: [], rowCount: 0, truncated: false });
    fireEvent.click(button('Run'));
    expect(await screen.findByText('syntax error at "FROM"')).toBeTruthy();
    // The same text twice: the history keeps the latest of them
    expect(loadHistory('1', '', 'pg').map(h => h.outcome)).toEqual(['failed']);
  });

  it('a server that cancelled the run shows it as cancelled', async () => {
    execute = () => refuse('cancelled', 'cancelled');
    await mount();
    type('SELECT 1');
    fireEvent.click(button('Run'));
    expect(await screen.findByText('Cancelled')).toBeTruthy();
  });

  it('shows the notices of a run in its Messages tab', async () => {
    execute = () => json({ success: true, source: 'pg', executionTime: 1, columns: ['n'], rows: [[1]], rowCount: 1, truncated: false, error: null, messages: ['NOTICE: relation exists'] });
    await mount();
    type('SELECT 1');
    fireEvent.click(button('Run'));
    fireEvent.click(await screen.findByRole('tab', { name: 'Messages' }));
    expect(await screen.findByText('NOTICE: relation exists')).toBeTruthy();
  });
});

describe('explain and format', () => {
  it('has no Explain without the capability', async () => {
    sources = [source('pg', { readOnly: false, capabilities: { ...CAPS, explain: false } })];
    await mount();
    expect(screen.queryByRole('button', { name: 'Explain' })).toBeNull();
    expect(button('Format')).toBeTruthy();
  });

  it('explains the selection or the statement under the cursor, never runs it, and shows a text plan', async () => {
    sources = [source('pg', { readOnly: false, kind: 'relational', capabilities: { ...CAPS, explain: true } })];
    await mount();
    expect(button('Explain').disabled).toBe(true);
    const text = 'SELECT 1;\nSELECT 2';
    type(text);
    select(text.length, text.length);
    fireEvent.click(button('Explain'));
    expect(await screen.findByText('Seq Scan on users')).toBeTruthy();
    expect(requests('/data-explorer/explain')[0].body).toMatchObject({ source: 'pg', query: 'SELECT 2' });
    expect(executed()).toHaveLength(0);

    select(0, 8);
    fireEvent.click(button('Explain'));
    await waitFor(() => expect(requests('/data-explorer/explain')).toHaveLength(2));
    expect(requests('/data-explorer/explain')[1].body).toMatchObject({ query: 'SELECT 1' });

    fireEvent.click(await screen.findByRole('button', { name: 'Hide plan' }));
    expect(screen.queryByText('Seq Scan on users')).toBeNull();
  });

  it('shows a tree plan as an indented list with cost and rows', async () => {
    sources = [source('pg', { readOnly: false, capabilities: { ...CAPS, explain: true } })];
    explainAnswer = () => json({
      source: 'pg', format: 'tree', raw: {},
      plan: { label: 'Hash Join', cost: 12.5, children: [{ label: 'Seq Scan', detail: 'on users', rows: 40, children: [] }] },
    });
    await mount();
    type('SELECT 1');
    fireEvent.click(button('Explain'));
    const plan = await screen.findByRole('region', { name: 'Plan' });
    expect(within(plan).getByText('Hash Join')).toBeTruthy();
    expect(within(plan).getByText(/cost 12.5/)).toBeTruthy();
    expect(within(plan).getByText('Seq Scan').parentElement?.textContent).toContain('on users · 40 rows');
    expect(within(plan).getAllByRole('listitem')).toHaveLength(2);
  });

  it('shows why an explain failed', async () => {
    sources = [source('pg', { readOnly: false, capabilities: { ...CAPS, explain: true } })];
    explainAnswer = () => json({ error: 'cannot explain this', errorCode: 'not_supported' });
    await mount();
    type('SELECT 1');
    fireEvent.click(button('Explain'));
    expect(await screen.findByText('cannot explain this')).toBeTruthy();
    expect(screen.getByText('The query could not be explained')).toBeTruthy();
  });

  it('Format lays the SQL out and can be undone by the editor (it replaces the text)', async () => {
    await mount();
    type('select a from t where b = 1');
    fireEvent.click(button('Format'));
    expect(editor().value).toBe('SELECT a\nFROM t\nWHERE b = 1');
    expect(button('Format')).toBeTruthy();
  });

  it('Format leaves text it cannot read as it is', async () => {
    await mount();
    type("select 'open from t");
    fireEvent.click(button('Format'));
    expect(editor().value).toBe("select 'open from t");
  });
});

describe('the editor', () => {
  it('is the code editor of the source language with its documentKey, dialect and parameter names', async () => {
    await mount();
    type('SELECT @a, @b');
    const props = editorProps[editorProps.length - 1];
    expect(props.language).toBe('sql');
    expect(props.documentKey).toBe(state.state.requests.length ? props.documentKey : undefined);
    expect(props.documentKey).toBeTruthy();
    expect(props.dialect).toBe('postgresql');
    expect(props.fill).toBe(true);
    expect(props.parameters).toEqual(['a', 'b']);
    expect(props.label).toBe('Query');
  });

  it('keeps the parameters with the tab across a remount', async () => {
    await mount();
    type('SELECT @who');
    { const b = screen.getByRole('button', { name: /Parameters/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); }
    fireEvent.change(screen.getByLabelText('who'), { target: { value: 'ada' } });
    await flush(350);
    expect(loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs[0].parameters).toEqual([{ name: 'who', type: 'auto', value: 'ada' }]);

    await remount();
    { const b = screen.getByRole('button', { name: /Parameters/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); }
    expect((screen.getByLabelText('who') as HTMLInputElement).value).toBe('ada');
    fireEvent.click(button('Run'));
    await waitFor(() => expect(executed()).toHaveLength(1));
    expect(executed()[0].parameters).toEqual({ who: 'ada' });
  });

  it('shows the parameters panel by capability, and for SQL on older servers', async () => {
    sources = [source('pg', { readOnly: false, capabilities: { ...CAPS, parameters: false } })];
    await mount();
    type('SELECT @a');
    expect(screen.queryByRole('button', { name: /Parameters/ })).toBeNull();
    act(() => unmount?.());
    localStorage.clear();
    sources = [OLD];
    await mount();
    expect(screen.queryByRole('button', { name: /Parameters/ })).toBeNull();
    type('SELECT @a');
    expect(screen.getByRole('button', { name: /Parameters/ })).toBeTruthy();
  });

  it('puts the name from the tree at the cursor, with a space where it touches a word', async () => {
    sources = [source('pg', { readOnly: false, dialect: 'postgres', kind: 'relational', capabilities: { ...CAPS, objects: true } })];
    objectsAnswer = () => ({ source: 'pg', items: [{ name: 'users', label: 'users', type: 'table' }], total: 1 });
    await mount();
    await screen.findByRole('tree');
    type('SELECT  FROM x');
    editor().setSelectionRange(6, 6);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for users' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Insert name into the editor' }));
    expect(editor().value).toBe('SELECT users  FROM x');
    // After a space it goes as it is; after a word, with a space
    editor().setSelectionRange(14, 14);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for users' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Insert name into the editor' }));
    expect(editor().value).toBe('SELECT users  users FROM x');
    editor().setSelectionRange(editor().value.length, editor().value.length);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for users' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Insert name into the editor' }));
    expect(editor().value).toBe('SELECT users  users FROM x users');
  });
});

describe('completions of the other languages', () => {
  const listing = (...names: string[]) => ({ source: 'x', items: names.map(name => ({ name, label: name, type: 'table' })), total: names.length });
  const last = () => editorProps[editorProps.length - 1];
  const labels = () => (last().completions ?? []).map(c => c.label);

  it('mongo: the collections the tree listed, the fields of a described one, methods and operators', async () => {
    sources = [source('mongo', { language: 'json', readOnly: false, kind: 'document', capabilities: { ...CAPS, objects: true, describe: true } })];
    objectsAnswer = () => listing('users', 'orders');
    describeAnswer = name => ({ source: 'mongo', object: { name, label: name, type: 'collection' }, fields: [{ name: 'email', type: 'string' }], indexes: [], references: [], properties: [] });
    await mount();
    await screen.findByRole('tree');
    expect(last().language).toBe('mongo');
    expect(labels()).toEqual(expect.arrayContaining(['db', 'find', 'aggregate', 'insertOne', 'deleteMany', 'db.users', 'users', 'db.orders', '$match', '$gte']));
    expect(labels()).not.toContain('email');
    fireEvent.keyDown(screen.getByRole('treeitem', { name: /^users/ }), { key: 'ArrowRight' });
    await waitFor(() => expect(labels()).toContain('email'));
    expect(last().dialect).toBeUndefined();
  });

  it('mongo on a read-only source offers no write method', async () => {
    sources = [source('mongo', { language: 'json', readOnly: true, kind: 'document', capabilities: { ...CAPS, objects: true } })];
    objectsAnswer = () => listing('users');
    await mount();
    await screen.findByRole('tree');
    expect(labels()).toContain('find');
    expect(labels()).not.toContain('insertOne');
  });

  it('redis: read commands, write commands only when writable, and the keys the tree listed', async () => {
    sources = [source('cache', { language: 'redis', readOnly: false, kind: 'keyvalue', capabilities: { ...CAPS, objects: true, browse: 'cursor' } })];
    objectsAnswer = () => ({ source: 'cache', items: [{ name: 'session:1', label: 'session:1', type: 'string' }], nextCursor: '' });
    await mount();
    await screen.findByRole('tree');
    expect(last().language).toBe('redis');
    expect(labels()).toEqual(expect.arrayContaining(['GET', 'HGETALL', 'ZRANGE', 'SCAN', 'INFO', 'SET', 'ZREM', 'session:1']));
  });

  it('elasticsearch: verbs, the paths of the listed indices and the query DSL keys', async () => {
    sources = [source('search', { language: 'elasticsearch', readOnly: true, kind: 'search', capabilities: { ...CAPS, objects: true } })];
    objectsAnswer = () => listing('logs');
    await mount();
    await screen.findByRole('tree');
    expect(last().language).toBe('http');
    expect(labels()).toEqual(expect.arrayContaining(['GET', 'POST', '/logs/_search', '/logs/_count', '/logs/_mapping', '_cat/indices', 'bool', 'match_all', 'aggs', '_source']));
  });

  it('a source whose language the editor does not know gets a plain text editor with no words', async () => {
    sources = [source('misc', { language: 'graphql', readOnly: true, capabilities: { ...CAPS, parameters: false } })];
    await mount();
    expect(last().language).toBe('text');
    expect(labels()).toEqual([]);
  });
});
