// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CodeEditorProps } from '@qodalis/console-kit';
import { PlainCodeEditor, json } from '@qodalis/console-kit/testing';
import { flush, mountPage, rows } from '../saved/fixtures';
import { loadHistory, saveHistory, type HistoryEntry } from '../state/history';

vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => <PlainCodeEditor {...props} />,
}));

let unmount: (() => void) | undefined;
let page: Awaited<ReturnType<typeof mountPage>>;
const mount = async (options: Parameters<typeof mountPage>[0] = {}) => {
  page = await mountPage(options);
  unmount = page.unmount;
  return page;
};

const editor = () => screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(editor(), { target: { value: text } });
const run = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Run' }));
  await flush();
  await screen.findByRole('button', { name: 'Run' });
};
const openHistory = () => fireEvent.click(screen.getByRole('button', { name: 'History' }));
const list = () => within(screen.getByRole('list', { name: 'History' }));
const entries = () => list().queryAllByRole('listitem');
const tabNames = () => within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab').map(t => (t.textContent ?? '').replace('Unsaved changes', ''));
const stored = () => loadHistory('1', '', 'pg');
const entry = (id: string, text: string, at = '2026-12-26T10:00:00.000Z', over: Partial<HistoryEntry> = {}): HistoryEntry => ({ id, source: 'pg', text, at, durationMs: 12, rows: 3, outcome: 'ok', ...over });

beforeEach(() => localStorage.clear());
afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  document.body.innerHTML = '';
});

describe('history', () => {
  it('is collapsed at first, opens with its heading, and lists an entry after a run', async () => {
    await mount();
    expect(screen.queryByRole('list', { name: 'History' })).toBeNull();
    expect(screen.getByRole('button', { name: 'History' }).getAttribute('aria-expanded')).toBe('false');
    type('SELECT 1\nFROM t');
    await run();
    openHistory();
    expect(entries()).toHaveLength(1);
    // The first line, the outcome as an icon with its text, the duration and the rows
    expect(entries()[0].textContent).toContain('SELECT 1');
    expect(entries()[0].textContent).not.toContain('FROM t');
    expect(within(entries()[0]).getByRole('img', { name: 'Succeeded' })).toBeTruthy();
    expect(entries()[0].textContent).toMatch(/1 row/);
    expect(entries()[0].querySelector('time')?.getAttribute('title')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('qodalis-console.data-explorer.layout') ?? '{}')).toMatchObject({ historyOpen: true });
  });

  it('the same text twice in a row keeps one entry, with the last run\'s outcome and time', async () => {
    await mount({ routes: { '/data-explorer/execute': () => json({ success: false, source: 'pg', error: 'boom', errorCode: undefined, executionTime: 1 }, 200) } });
    openHistory();
    type('SELECT 1');
    await run();
    const first = stored();
    expect(first).toHaveLength(1);
    expect(first[0].outcome).toBe('failed');
    await flush(5);
    await run();
    expect(stored()).toHaveLength(1);
    expect(entries()).toHaveLength(1);
    expect(new Date(stored()[0].at).getTime()).toBeGreaterThanOrEqual(new Date(first[0].at).getTime());
  });

  it('updates the outcome of the most recent entry when the same text runs again', async () => {
    let ok = false;
    await mount({ routes: { '/data-explorer/execute': body => (ok ? rows(String(body.query)) : json({ success: false, source: 'pg', error: 'boom', executionTime: 1 })) } });
    openHistory();
    type('SELECT 1');
    await run();
    expect(within(entries()[0]).getByRole('img', { name: 'Failed' })).toBeTruthy();
    ok = true;
    await run();
    expect(entries()).toHaveLength(1);
    expect(within(entries()[0]).getByRole('img', { name: 'Succeeded' })).toBeTruthy();
  });

  it('the same text after another query is a new entry', async () => {
    await mount();
    openHistory();
    for (const text of ['SELECT 1', 'SELECT 2', 'SELECT 1']) {
      type(text);
      await run();
    }
    expect(entries().map(li => li.textContent)).toEqual([expect.stringContaining('SELECT 1'), expect.stringContaining('SELECT 2'), expect.stringContaining('SELECT 1')]);
    expect(stored().map(e => e.text)).toEqual(['SELECT 1', 'SELECT 2', 'SELECT 1']);
  });

  it('shows the entries of the active source only, newest first', async () => {
    saveHistory('1', '', 'pg', [entry('2', 'SELECT new', '2026-12-26T11:00:00.000Z'), entry('1', 'SELECT old')]);
    saveHistory('1', '', 'other', [entry('3', 'SELECT elsewhere', undefined, { source: 'other' })]);
    await mount({ path: '/?source=pg' });
    openHistory();
    expect(entries().map(li => li.textContent)).toEqual([expect.stringContaining('SELECT new'), expect.stringContaining('SELECT old')]);
  });

  it('names each entry\'s actions menu by the entry, so the buttons can be told apart', async () => {
    saveHistory('1', '', 'pg', [entry('1', 'SELECT alpha'), entry('2', 'SELECT beta')]);
    await mount();
    openHistory();
    expect(screen.getAllByRole('button', { name: /^Actions for / }).map(b => b.getAttribute('aria-label'))).toEqual([
      'Actions for SELECT alpha', 'Actions for SELECT beta',
    ]);
  });

  it('follows another window that changed the history (the storage event)', async () => {
    saveHistory('1', '', 'pg', [entry('1', 'SELECT alpha')]);
    await mount();
    openHistory();
    expect(entries()).toHaveLength(1);
    act(() => {
      localStorage.setItem('qodalis-console.data-explorer.history..1.pg', JSON.stringify([entry('2', 'SELECT beta'), entry('1', 'SELECT alpha')]));
      window.dispatchEvent(new StorageEvent('storage', { key: 'qodalis-console.data-explorer.history..1.pg' }));
    });
    expect(entries().map(li => li.textContent)).toEqual([expect.stringContaining('SELECT beta'), expect.stringContaining('SELECT alpha')]);
  });

  it('Run again is off for a query that was too long to keep in full (it would run a cut text)', async () => {
    saveHistory('1', '', 'pg', [entry('1', 'SELECT 1 /* cut */', undefined, { truncated: true })]);
    await mount();
    openHistory();
    fireEvent.click(screen.getByRole('button', { name: /^Actions for / }));
    const run = await screen.findByRole('menuitem', { name: 'Run again' });
    expect(run.getAttribute('aria-disabled')).toBe('true');
    expect(run.getAttribute('title')).toBe('This query was too long to keep in full, so it cannot be run again.');
  });

  it('Run again fills the parameters from the values kept for the text and runs; without kept values it opens the tab and does not run', async () => {
    const withParameter = 'SELECT * FROM t WHERE a = @a';
    saveHistory('1', '', 'pg', [entry('1', withParameter)]);
    const { requests } = await mount();
    openHistory();
    // Nothing kept for @a: the query opens for the person to fill in, it is not sent without its parameter
    fireEvent.click(screen.getByRole('button', { name: /^Actions for / }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Run again' }));
    await flush();
    expect(tabNames()).toEqual(['Query 1', 'Query 2']);
    expect(requests('/data-explorer/execute')).toHaveLength(0);
    // The values of an earlier run are kept for the text: they are filled in and the query runs with them
    { const b = screen.getByRole('button', { name: /Parameters/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); }
    fireEvent.change(screen.getByLabelText('a'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(requests('/data-explorer/execute')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: /^Actions for / }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Run again' }));
    await waitFor(() => expect(requests('/data-explorer/execute')).toHaveLength(2));
    expect(requests('/data-explorer/execute')[1].body).toMatchObject({ query: withParameter, parameters: { a: 7 } });
  });

  it('searches the text', async () => {
    saveHistory('1', '', 'pg', [entry('1', 'SELECT * FROM users'), entry('2', 'DELETE FROM logs')]);
    await mount();
    openHistory();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search history' }), { target: { value: 'logs' } });
    await waitFor(() => expect(entries()).toHaveLength(1), { timeout: 2000 });
    expect(entries()[0].textContent).toContain('DELETE FROM logs');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search history' }), { target: { value: 'zzz' } });
    expect(await screen.findByText('Nothing in the history matches "zzz".', undefined, { timeout: 2000 })).toBeTruthy();
  });

  it('says so when nothing ran yet', async () => {
    await mount();
    openHistory();
    expect(screen.getByText('Nothing has been run on this source yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear history' })).toBeNull();
  });

  it('opens an entry in a new tab (clean, not run) on a click and from the menu', async () => {
    saveHistory('1', '', 'pg', [entry('1', 'SELECT a'), entry('2', 'SELECT b')]);
    const { requests } = await mount();
    openHistory();
    fireEvent.click(list().getAllByRole('button').find(b => b.textContent?.includes('SELECT a'))!);
    expect(tabNames()).toEqual(['Query 1', 'Query 2']);
    expect(editor().value).toBe('SELECT a');
    fireEvent.click(screen.getAllByRole('button', { name: /^Actions for / })[1]);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open in a new tab' }));
    expect(tabNames()).toEqual(['Query 1', 'Query 2', 'Query 3']);
    expect(editor().value).toBe('SELECT b');
    expect(requests('/data-explorer/execute')).toHaveLength(0);
    expect(within(screen.getByRole('tablist', { name: 'Query tabs' })).queryByText('Unsaved changes')).toBeNull();
  });

  it('Insert into the editor puts the text at the cursor of the active tab', async () => {
    saveHistory('1', '', 'pg', [entry('1', 'WHERE id = 1')]);
    await mount();
    type('SELECT * FROM t ');
    editor().setSelectionRange(16, 16);
    openHistory();
    fireEvent.click(screen.getByRole('button', { name: /^Actions for / }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Insert into the editor' }));
    expect(editor().value).toBe('SELECT * FROM t WHERE id = 1');
  });

  it('Run again opens a tab and runs the text', async () => {
    saveHistory('1', '', 'pg', [entry('1', 'SELECT again')]);
    const { requests } = await mount();
    openHistory();
    fireEvent.click(screen.getByRole('button', { name: /^Actions for / }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Run again' }));
    await waitFor(() => expect(requests('/data-explorer/execute')).toHaveLength(1));
    expect((requests('/data-explorer/execute')[0].body as { query: string }).query).toBe('SELECT again');
    expect(tabNames()).toEqual(['Query 1', 'Query 2']);
    await waitFor(() => expect(stored().filter(e => e.text === 'SELECT again').length).toBe(1));
    // A new entry for the run (the same text as the latest one: it replaced it)
    expect(stored()[0].id).not.toBe('1');
  });

  it('Copy puts the text on the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    saveHistory('1', '', 'pg', [entry('1', 'SELECT copy me')]);
    const { state } = await mount();
    openHistory();
    fireEvent.click(screen.getByRole('button', { name: /^Actions for / }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('SELECT copy me'));
    await waitFor(() => expect(state.state.notices.some(n => n.message === 'Copied.')).toBe(true));
  });

  it('Remove drops one entry', async () => {
    saveHistory('1', '', 'pg', [entry('1', 'SELECT a'), entry('2', 'SELECT b')]);
    await mount();
    openHistory();
    fireEvent.click(screen.getAllByRole('button', { name: /^Actions for / })[0]);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(stored().map(e => e.id)).toEqual(['2']);
  });

  it('Clear history asks first: Cancel keeps it, Clear empties it', async () => {
    saveHistory('1', '', 'pg', [entry('1', 'SELECT a'), entry('2', 'SELECT b')]);
    await mount();
    openHistory();
    fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
    const ask = await screen.findByRole('dialog', { name: 'Clear the history of pg?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(stored()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(stored()).toHaveLength(0));
    expect(screen.getByText('Nothing has been run on this source yet.')).toBeTruthy();
  });

  it('is paged in the browser (20 per page) with the page in the URL', async () => {
    saveHistory('1', '', 'pg', Array.from({ length: 45 }, (_, i) => entry(`e${i}`, `SELECT ${i}`)));
    const { state } = await mount();
    openHistory();
    expect(entries()).toHaveLength(20);
    expect(entries()[0].textContent).toContain('SELECT 0');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(entries()[0].textContent).toContain('SELECT 20'));
    expect(state.state.path).toContain('historypage=2');
  });

  it('shows the outcome of a refused run, a cancelled run and its time', async () => {
    saveHistory('1', '', 'pg', [
      entry('1', 'SELECT a', undefined, { outcome: 'refused' }), entry('2', 'SELECT b', undefined, { outcome: 'cancelled', durationMs: 2500 }),
      entry('3', 'SELECT c', undefined, { outcome: 'failed', durationMs: 450 }),
    ]);
    await mount();
    openHistory();
    expect(within(entries()[0]).getByRole('img', { name: 'Refused' })).toBeTruthy();
    expect(within(entries()[1]).getByRole('img', { name: 'Cancelled' })).toBeTruthy();
    expect(entries()[1].textContent).toContain('2.5 s');
    expect(entries()[2].textContent).toContain('450 ms');
  });
});
