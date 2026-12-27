// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import ExportMenu from './ExportMenu';
import { caps, mountNode, relational } from './testUtils';

let unmount: (() => void) | undefined;
let saved: { name: string; blob: Blob }[];

beforeEach(() => {
  localStorage.clear();
  saved = [];
  let last: Blob | undefined;
  Object.assign(URL, { createObjectURL: (blob: Blob) => { last = blob; return 'blob:x'; }, revokeObjectURL: () => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, blob: last! });
  });
});
afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const exportable = relational({ capabilities: caps({ export: true }) });
type Body = { source: string; query?: string; object?: string; format: string; parameters?: Record<string, unknown>; requestId?: string };

const CSV = (n: number) => `a,b\n${Array.from({ length: n }, (_, i) => `${i},"x,${i}"`).join('\n')}`;
const reply = (body: string, limit?: number) => new Response(body, { status: 200, headers: limit === undefined ? {} : { 'X-Qcli-Export-Max-Rows': String(limit) } });

async function mount(server: (body: Body, init?: RequestInit) => Response | Promise<Response>, props: Partial<Parameters<typeof ExportMenu>[0]> = {}) {
  const mounted = await mountNode(<ExportMenu source={exportable} query="SELECT * FROM t" {...props} />, {
    server: (path, init) => {
      if (path.endsWith('/data-explorer/export')) return server(JSON.parse(String(init?.body)) as Body, init);
      return new Response(null, { status: 204 });
    },
  });
  unmount = mounted.unmount;
  return mounted;
}
const choose = (format: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Export' }));
  fireEvent.click(screen.getByRole('menuitem', { name: format }));
};
const exportRequests = (mounted: Awaited<ReturnType<typeof mount>>) => mounted.state.state.requests.filter(r => r.path.endsWith('/export')).map(r => r.body as Body);

describe('export', () => {
  it('is not there without the capability', async () => {
    await mountNode(<ExportMenu source={relational()} query="SELECT 1" />).then(m => { unmount = m.unmount; });
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  });

  it('asks the route for CSV, JSON and NDJSON of the last run query with its parameters, and saves each as <source>-<stamp>.<ext>', async () => {
    const mounted = await mount(body => reply(body.format === 'json' ? '[{"a":1}]' : body.format === 'ndjson' ? '{"a":1}\n' : CSV(2), 100000), { parameters: { id: 7 } });
    for (const format of ['CSV', 'JSON', 'NDJSON']) {
      choose(format);
      await waitFor(() => expect(saved).toHaveLength(['CSV', 'JSON', 'NDJSON'].indexOf(format) + 1));
    }
    expect(exportRequests(mounted)).toMatchObject([
      { source: 'pg', query: 'SELECT * FROM t', format: 'csv', parameters: { id: 7 } },
      { source: 'pg', query: 'SELECT * FROM t', format: 'json' },
      { source: 'pg', query: 'SELECT * FROM t', format: 'ndjson' },
    ]);
    expect(exportRequests(mounted).every(b => typeof b.requestId === 'string' && b.requestId.length > 0)).toBe(true);
    expect(saved[0].name).toMatch(/^pg-\d{8}-\d{6}\.csv$/);
    expect(saved[1].name).toMatch(/^pg-\d{8}-\d{6}\.json$/);
    expect(saved[2].name).toMatch(/^pg-\d{8}-\d{6}\.ndjson$/);
    expect(screen.queryByText(/reached the limit/)).toBeNull();
  });

  it('exports an object as the object tab browses it', async () => {
    const mounted = await mount(() => reply(CSV(1), 100), { query: undefined, object: 'public.users' });
    choose('CSV');
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(exportRequests(mounted)).toMatchObject([{ source: 'pg', object: 'public.users', format: 'csv' }]);
    expect(exportRequests(mounted)[0].query).toBeUndefined();
  });

  it('says the export reached the limit when the records it got equal the server\'s limit', async () => {
    await mount(() => reply(CSV(5), 5));
    choose('CSV');
    expect(await screen.findByText('The export reached the limit of 5 rows; there may be more.')).toBeTruthy();
    expect(saved).toHaveLength(1);
  });

  it('counts records by the format: quoted line breaks in CSV, NDJSON lines, JSON elements', async () => {
    await mount(body => reply(body.format === 'csv' ? 'a\n"x\ny"\n"z"\n' : body.format === 'json' ? '[1,2,3]' : '{}\n{}\n', 2));
    choose('CSV');
    expect(await screen.findByText(/reached the limit of 2 rows/)).toBeTruthy();
    choose('JSON');
    await waitFor(() => expect(screen.queryByText(/reached the limit/)).toBeNull());
    await waitFor(() => expect(saved).toHaveLength(2));
    expect(screen.queryByText(/reached the limit/)).toBeNull();
    choose('NDJSON');
    expect(await screen.findByText(/reached the limit of 2 rows/)).toBeTruthy();
  });

  it('shows the server\'s message as an error when the export is refused or fails', async () => {
    const mounted = await mount(body => (body.format === 'csv'
      ? new Response(JSON.stringify({ error: 'You may not export from this source.' }), { status: 403, headers: { 'Content-Type': 'application/json' } })
      : new Response('boom', { status: 500 })));
    choose('CSV');
    await waitFor(() => expect(mounted.state.state.notices).toEqual([{ message: 'Export failed: You may not export from this source.', kind: 'error' }]));
    choose('JSON');
    await waitFor(() => expect(mounted.state.state.notices).toHaveLength(2));
    expect(mounted.state.state.notices[1]).toMatchObject({ kind: 'error' });
    expect(saved).toHaveLength(0);
  });

  it('a 200 JSON refusal (not_supported, single_statement, masked_column) is a message, never a saved file', async () => {
    const refusal = (code: string, error: string) => new Response(JSON.stringify({ success: false, error, errorCode: code }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const mounted = await mount(body => (body.format === 'csv' ? refusal('not_supported', 'This source cannot export.') : body.format === 'json' ? refusal('single_statement', 'One statement only.') : refusal('masked_column', 'A masked column.')));
    choose('CSV');
    await waitFor(() => expect(mounted.state.state.notices).toHaveLength(1));
    choose('JSON');
    await waitFor(() => expect(mounted.state.state.notices).toHaveLength(2));
    choose('NDJSON');
    await waitFor(() => expect(mounted.state.state.notices).toHaveLength(3));
    expect(mounted.state.state.notices.map(n => n.message)).toEqual([
      'Export failed: This source cannot export.', 'Export failed: One statement only.', 'Export failed: A masked column.',
    ]);
    expect(saved).toHaveLength(0);
    expect(screen.queryByText(/reached the limit/)).toBeNull();
  });

  it('a real JSON export (it has Content-Disposition: attachment) is saved even though it is JSON', async () => {
    await mount(() => new Response('[{"a":1},{"a":2}]', { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="x.json"', 'X-Qcli-Export-Max-Rows': '2' } }));
    choose('JSON');
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(await screen.findByText(/reached the limit of 2 rows/)).toBeTruthy();
  });

  it('shows Exporting… while it runs and cancel aborts the request and tells the server', async () => {
    let signal: AbortSignal | null | undefined;
    const mounted = await mount((_body, init) => {
      signal = init?.signal;
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    });
    choose('CSV');
    expect(await screen.findByText('Exporting…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
    const id = exportRequests(mounted)[0].requestId;

    fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
    await waitFor(() => expect(signal?.aborted).toBe(true));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy());
    expect(mounted.state.state.requests.find(r => r.path.endsWith('/cancel'))?.body).toEqual({ requestId: id });
    expect(mounted.state.state.notices).toEqual([]);
    expect(saved).toHaveLength(0);
  });

  it('is disabled with nothing to export', async () => {
    await mount(() => reply(''), { query: undefined });
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(screen.getByRole('menuitem', { name: 'CSV' }).getAttribute('aria-disabled')).toBe('true');
  });
});
