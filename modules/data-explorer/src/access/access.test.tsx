// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CodeEditorProps } from '@qodalis/console-kit';
import { PlainCodeEditor } from '@qodalis/console-kit/testing';
import type { DataExplorerAccess, DataExplorerSource } from '../api';
import { ALL, KEYVALUE, RELATIONAL, mountPage, object, type Routes } from '../tree/fixtures';
import { resetAccessLines } from './AccessLine';
import { accessLine, canChange, toneOf } from './AccessTab';

vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => <PlainCodeEditor {...props} />,
  copyText: vi.fn(async () => true),
}));

const withAccess = (source: DataExplorerSource, over: Partial<DataExplorerSource> = {}): DataExplorerSource => ({ ...source, ...over, capabilities: { ...(source.capabilities ?? ALL), access: true } });
const PG = withAccess(RELATIONAL, { readOnly: true, dialect: 'postgres' });

const access = (over: Partial<DataExplorerAccess> = {}): DataExplorerAccess => ({
  source: 'pg',
  account: { name: 'postgres', database: 'postgres', superuser: true },
  roles: ['pg_read_all_data', 'pg_write_all_data'],
  server: { product: 'PostgreSQL', version: '17.12' },
  readOnlySource: true,
  summary: { read: 'all', write: 'all', ddl: 'yes', admin: 'yes' },
  objects: { items: [{ object: 'customers', namespace: 'public', privileges: ['select', 'insert', 'update', 'delete'] }, { object: 'sales.orders', namespace: 'sales', privileges: ['select'] }], total: 2 },
  grants: ['GRANT SELECT ON "public"."customers" TO "postgres"'],
  notes: ['The source is read-only here although the account may write.'],
  ...over,
});

let unmount: (() => void) | undefined;
let page: Awaited<ReturnType<typeof mountPage>>;

async function mountAccess(source: DataExplorerSource, data: DataExplorerAccess | ((url: URL) => unknown), routes: Routes = {}, open = true) {
  page = await mountPage([source], { objects: () => ({ source: source.name, items: [object('customers')], total: 1 }), access: typeof data === 'function' ? data : () => data, ...routes });
  unmount = page.unmount;
  await screen.findByRole('tree');
  if (open) {
    fireEvent.click(screen.getByRole('button', { name: 'Access' }));
    await screen.findByRole('heading', { level: 2 });
  }
}
const summary = (kind: string) => document.querySelector(`[data-summary="${kind}"]`)!.textContent;
const allRequests = () => page.requests('/access').map(r => new URL(r.path, 'http://x').searchParams);
/** What the tab asked (the source card's one-line summary asks for a single row, without a page). */
const requests = () => allRequests().filter(p => p.has('page'));

beforeEach(() => {
  localStorage.clear();
  resetAccessLines();
});
afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  document.body.innerHTML = '';
});

describe('the Access tab: read-only line and masking', () => {
  const ONLY = 'This source is read-only here: the server refuses writes whatever the account may do.';

  it('a read-only source says the server refuses writes whatever the account may do', async () => {
    await mountAccess(PG, access());
    expect(screen.getByText(ONLY)).toBeTruthy();
  });

  it('a writable source does not say it', async () => {
    await mountAccess(withAccess(RELATIONAL, { readOnly: false }), access({ readOnlySource: false }));
    expect(screen.queryByText(ONLY)).toBeNull();
  });

  it.each([
    ['strict', /Masking: strict\. Queries the server cannot follow are refused/],
    ['results', /Masking: results only\. Columns are hidden by name only/],
    ['off', /Masking is off/],
  ] as const)('masking %s: a line in the tab', async (masking, text) => {
    await mountAccess({ ...PG, masking }, access());
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('no masking field: no masking line', async () => {
    await mountAccess(PG, access());
    expect(document.querySelector('[data-masking]')).toBeNull();
  });
});

describe('the Access tab', () => {
  it('shows the account, its flags, the server and the four summary words with their legend', async () => {
    await mountAccess(PG, access());
    expect(screen.getByRole('heading', { level: 2, name: 'postgres' })).toBeTruthy();
    expect(screen.getByText('Superuser')).toBeTruthy();
    expect(screen.getByText('Database: postgres')).toBeTruthy();
    expect(screen.getByText('Server: PostgreSQL 17.12')).toBeTruthy();
    expect(summary('read')).toBe('ReadAll');
    expect(summary('write')).toBe('WriteAll');
    expect(summary('ddl')).toBe('DDLYes');
    expect(summary('admin')).toBe('AdminYes');
    expect(screen.getByText('Every one of the tables the source lists')).toBeTruthy();
    expect(screen.getByText('The server could not tell (see the notes)')).toBeTruthy();
  });

  it('explains the two layers: the source here, and the database account', async () => {
    await mountAccess(PG, access());
    const table = screen.getByRole('table', { name: 'Two layers decide what can be done' });
    expect(within(table).getByRole('row', { name: /This source here\s*Read-only/ })).toBeTruthy();
    expect(within(table).getByRole('row', { name: /The database account\s*Can write/ })).toBeTruthy();
    expect(screen.getByText('The source is read-only here although the account may write.')).toBeTruthy();
  });

  it('shows a restricted account: cannot write, with its roles, its raw grants and its privileges', async () => {
    await mountAccess(PG, access({
      account: { name: 'app_ro', database: 'shop' }, roles: ['reader'], summary: { read: 'some', write: 'none', ddl: 'no', admin: 'no' }, notes: [],
      objects: { items: [{ object: 'customers', namespace: 'public', privileges: ['select'] }], total: 1 },
    }));
    expect(screen.queryByText('Superuser')).toBeNull();
    expect(summary('read')).toBe('ReadSome');
    expect(summary('write')).toBe('WriteNone');
    expect(screen.getByRole('row', { name: /The database account\s*Cannot write/ })).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Roles' })).getByText('reader')).toBeTruthy();
    expect((screen.getByLabelText('Grants of the account (read-only)') as HTMLTextAreaElement).value).toBe('GRANT SELECT ON "public"."customers" TO "postgres"');
    const row = screen.getByRole('row', { name: /customers/ });
    expect(within(row).getByText('select')).toBeTruthy();
  });

  it('copies the grants', async () => {
    await mountAccess(PG, access());
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(page.state.state.notices.map(n => n.message)).toContain('Grants copied'));
  });

  it('says who sees roles and grants when the server says it left them out (grantsHidden)', async () => {
    await mountAccess(PG, access({ roles: undefined, grants: undefined, grantsHidden: true }));
    expect(screen.getByText('Roles and raw grants are shown to people with the data:manage permission')).toBeTruthy();
    expect(screen.queryByText('This account has no explicit grants')).toBeNull();
    expect(screen.queryByLabelText('Grants of the account (read-only)')).toBeNull();
  });

  it('says the account has no explicit grants when nothing was left out (SQLite, for one), whatever the dialect', async () => {
    const sqlite = withAccess(RELATIONAL, { name: 'lite', dialect: 'sqlite', readOnly: false });
    await mountAccess(sqlite, access({ source: 'lite', account: { name: 'demo.db' }, roles: undefined, grants: undefined, readOnlySource: false, summary: { read: 'all', write: 'all', ddl: 'yes', admin: 'no' }, notes: [] }));
    expect(screen.getByText('This account has no explicit grants')).toBeTruthy();
    expect(screen.queryByText(/data:manage/)).toBeNull();
    expect(screen.queryByText(/SQLite has no accounts/)).toBeNull();
    expect(screen.getByRole('row', { name: /This source here\s*Read and write/ })).toBeTruthy();
  });

  it('a PostgreSQL account with nothing to hide gets the same line (no guess from the dialect)', async () => {
    await mountAccess(PG, access({ roles: undefined, grants: undefined }));
    expect(screen.getByText('This account has no explicit grants')).toBeTruthy();
    expect(screen.queryByText(/data:manage/)).toBeNull();
  });

  it('shows the grants that are present and says nothing about hidden ones (older server: no field)', async () => {
    await mountAccess(PG, access());
    expect(screen.getByLabelText('Grants of the account (read-only)')).toBeTruthy();
    expect(screen.queryByText(/data:manage/)).toBeNull();
    expect(screen.queryByText('This account has no explicit grants')).toBeNull();
  });

  it('shows the key patterns of Redis as grants, and its note, with no per-object list', async () => {
    const redis = withAccess(KEYVALUE, { name: 'cache', readOnly: false });
    await mountAccess(redis, access({
      source: 'cache', account: { name: 'default', superuser: true }, roles: undefined, server: { product: 'Redis', version: '7.4' }, readOnlySource: false,
      summary: { read: 'all', write: 'all', ddl: 'no', admin: 'yes' }, objects: { items: [], total: 0 },
      grants: ['flags: on nopass', 'keys: ~*', 'commands: +@all'], notes: ['Redis has no per-object list: the key patterns the account may use are in the grants.'],
    }));
    expect((screen.getByLabelText('Grants of the account (read-only)') as HTMLTextAreaElement).value).toContain('keys: ~*');
    expect(screen.getByText(/Redis has no per-object list/)).toBeTruthy();
    expect(screen.getByText(/No privileges to list per object \(keys\)/)).toBeTruthy();
    expect(screen.queryByRole('table', { name: /Privileges on/ })).toBeNull();
  });

  it('pages on the server with the page in the URL, and searches', async () => {
    const items = (from: number) => Array.from({ length: 20 }, (_, i) => ({ object: `t${from + i}`, namespace: 'public', privileges: ['select'] }));
    await mountAccess(PG, url => access({ objects: { items: items((Number(url.searchParams.get('page') ?? 1) - 1) * 20), total: 120 } }));
    expect(requests()[0].get('page')).toBe('1');
    expect(requests()[0].get('size')).toBe('20');
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await waitFor(() => expect(requests().some(p => p.get('page') === '2')).toBe(true));
    expect(page.state.state.path).toMatch(/access-[^=]+-page=2/);
    expect(await screen.findByText('t20')).toBeTruthy();
    const box = within(screen.getByRole('tabpanel')).getAllByRole('searchbox')[0];
    fireEvent.change(box, { target: { value: 'ord' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(requests().some(p => p.get('q') === 'ord' && p.get('page') === '1')).toBe(true));
    expect(page.state.state.path).toMatch(/access-[^=]+-q=ord/);
    expect(page.state.state.path).not.toMatch(/-page=/);
  });

  it('reads the account again, bypassing the cache, on Refresh', async () => {
    await mountAccess(PG, access());
    expect(requests().every(p => !p.has('refresh'))).toBe(true);
    const before = requests().length;
    fireEvent.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(requests().length).toBeGreaterThan(before));
    expect(requests()[requests().length - 1].get('refresh')).toBe('true');
    // Only that request bypasses the cache: a search after it is an ordinary request
    const box = within(screen.getByRole('tabpanel')).getAllByRole('searchbox')[0];
    fireEvent.change(box, { target: { value: 'ord' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(requests().some(p => p.get('q') === 'ord')).toBe(true));
    expect(requests().filter(p => p.get('q') === 'ord').every(p => !p.has('refresh'))).toBe(true);
  });

  it('shows an error with a retry, and says when the source cannot', async () => {
    let n = 0;
    await mountAccess(PG, url => (url.searchParams.has('page') && ++n === 1 ? new Response(JSON.stringify({ error: 'down' }), { status: 500 }) : access()), {}, false);
    fireEvent.click(screen.getByRole('button', { name: 'Access' }));
    expect(await screen.findByText('Could not load the access')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'postgres' })).toBeTruthy();
  });
});

describe('the one line on the source card', () => {
  it('says who the source connects as and what that account may do, in a warning tone for a superuser', async () => {
    await mountAccess(PG, access(), {}, false);
    const line = await screen.findByRole('button', { name: /Connects as postgres/ });
    expect(line.textContent).toBe('⚠ Connects as postgres · reads all · writes all · superuser');
    expect(line.getAttribute('data-tone')).toBe('warning');
    expect(allRequests()[0].get('size')).toBe('1');
    fireEvent.click(line);
    expect(await screen.findByRole('heading', { level: 2, name: 'postgres' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Access: pg' })).toBeTruthy();
  });

  it('warns when a read-only source has an account that can write, and not for a read-only account', async () => {
    await mountAccess(PG, access({ account: { name: 'app' }, summary: { read: 'all', write: 'some', ddl: 'no', admin: 'no' } }), {}, false);
    expect((await screen.findByRole('button', { name: /Connects as app/ })).getAttribute('data-tone')).toBe('warning');
    act(() => unmount?.());
    document.body.innerHTML = '';
    resetAccessLines();
    await mountAccess(PG, access({ account: { name: 'app_ro' }, summary: { read: 'some', write: 'none', ddl: 'no', admin: 'no' } }), {}, false);
    const quiet = await screen.findByRole('button', { name: /Connects as app_ro/ });
    expect(quiet.textContent).toBe('Connects as app_ro · reads some · no writes');
    expect(quiet.getAttribute('data-tone')).toBe('normal');
  });

  it('does not warn for a writable source whose account writes', async () => {
    await mountAccess(withAccess(RELATIONAL, { readOnly: false }), access({ account: { name: 'app' }, readOnlySource: false, summary: { read: 'all', write: 'all', ddl: 'no', admin: 'no' } }), {}, false);
    expect((await screen.findByRole('button', { name: /Connects as app/ })).getAttribute('data-tone')).toBe('normal');
  });

  it('is not shown for a source without the access capability', async () => {
    await mountAccess({ ...RELATIONAL }, access(), {}, false);
    expect(screen.queryByRole('button', { name: /Connects as/ })).toBeNull();
    expect(allRequests()).toHaveLength(0);
  });
});

describe('the words', () => {
  it('tones: reading is plain, rights that change things are warnings, none of them is the safe side', () => {
    expect(toneOf('read', 'all')).toBe('info');
    expect(toneOf('read', 'none')).toBe('neutral');
    expect(toneOf('write', 'all')).toBe('warning');
    expect(toneOf('write', 'none')).toBe('success');
    expect(toneOf('ddl', 'yes')).toBe('warning');
    expect(toneOf('admin', 'no')).toBe('success');
    expect(toneOf('admin', 'unknown')).toBe('neutral');
  });
  it('can change: write, structure or administration', () => {
    const summary = (write: 'all' | 'none', ddl: 'yes' | 'no', admin: 'yes' | 'no') => ({ summary: { read: 'all' as const, write, ddl, admin } });
    expect(canChange(summary('none', 'no', 'no'))).toBe(false);
    expect(canChange(summary('none', 'yes', 'no'))).toBe(true);
    expect(canChange(summary('none', 'no', 'yes'))).toBe(true);
    expect(accessLine((k: string) => k, access()).warning).toBe(true);
  });
});
