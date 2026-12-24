// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { FLOWS, flow, flowsServer, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

beforeAll(() => {
  // jsdom has no Blob.text
  if (!Blob.prototype.text) {
    Blob.prototype.text = function (this: Blob) {
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(this);
      });
    };
  }
});
beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

async function renderPage(path = '/', options: Options = {}, permissions = ['*']) {
  const server = flowsServer(options);
  fake = fakeConsole('flows', { server: server.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return server;
}

const rowOf = (name: string) => screen.getByRole('link', { name }).closest('tr') as HTMLElement;
const lists = (s: Awaited<ReturnType<typeof renderPage>>) => s.calls.filter(c => c.method === 'GET' && c.path.split('?')[0] === '/api/v1/qcli/flows');
const posts = (s: Awaited<ReturnType<typeof renderPage>>, suffix: string) => s.calls.filter(c => c.method === 'POST' && c.path.split('?')[0].endsWith(suffix));
const openMenu = (scope: HTMLElement) => fireEvent.click(within(scope).getByRole('button', { name: 'More actions' }));
const many = (n: number) => Array.from({ length: n }, (_, i) => flow(`f${String(i + 1).padStart(2, '0')}`));

describe('list', () => {
  it('the list shows flows paged from the server and keeps page and size in the URL', async () => {
    const s = await renderPage('/', { flows: many(45) });
    await screen.findByRole('link', { name: 'f01' });
    expect(screen.queryByRole('link', { name: 'f21' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(fake.state.path).toContain('page=2'));
    expect(await screen.findByRole('link', { name: 'f21' })).toBeTruthy();
    expect(lists(s).some(c => c.path.includes('page=2') && c.path.includes('size=20'))).toBe(true);
  });

  it('opens on the page and size of the link', async () => {
    const s = await renderPage('/?page=2&size=50', { flows: many(120) });
    expect(await screen.findByRole('link', { name: 'f51' })).toBeTruthy();
    expect(lists(s)[0].path).toContain('page=2&size=50');
  });

  it('search and the enabled filter go to the server', async () => {
    const s = await renderPage('/');
    await screen.findByRole('link', { name: 'big-orders' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'nightly' } });
    await waitFor(() => expect(fake.state.path).toContain('q=nightly'));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'big-orders' })).toBeNull());
    expect(screen.getByRole('link', { name: 'nightly-report' })).toBeTruthy();
    expect(lists(s).some(c => c.path.includes('q=nightly'))).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await screen.findByRole('link', { name: 'big-orders' });
    await chooseOption('State', 'Disabled');
    await waitFor(() => expect(fake.state.path).toContain('enabled=false'));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'big-orders' })).toBeNull());
    expect(lists(s).some(c => c.path.includes('enabled=false'))).toBe(true);
    expect(fake.state.path).not.toContain('page=');
  });

  it('without flows:read the page shows NoAccessState', async () => {
    const s = await renderPage('/', {}, ['flows:edit']);
    expect(await screen.findByText(/have access to this page/)).toBeTruthy();
    expect(screen.getByText(/flows:read/)).toBeTruthy();
    expect(lists(s)).toHaveLength(0);
  });

  it('a 404 from /flows/steps shows the "needs the server plugin" page', async () => {
    // What a server without the plugin answers: its own HTML 404 page
    const html = new Response('<!DOCTYPE html><html><head><title>Error</title></head><body><pre>Cannot GET /api/v1/qcli/flows/steps</pre></body></html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
    await renderPage('/', { steps: html });
    const notice = await screen.findByTestId('missing-server-plugin');
    expect(notice.textContent).toContain('This page needs the server plugin Flows');
  });

  it('a failed list shows the error with Retry', async () => {
    const s = await renderPage('/', { list: json({ error: 'boom' }, 500) });
    expect(await screen.findByText('The flows could not be loaded')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(lists(s).length).toBeGreaterThan(1));
  });

  it('shows an empty state, with New only for flows:edit', async () => {
    await renderPage('/', { flows: [] });
    expect(await screen.findByText('No flows yet.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'New flow' })).toHaveLength(2);
    cleanup();
    unmount?.();
    await renderPage('/', { flows: [] }, ['flows:read']);
    await screen.findByText('No flows yet.');
    expect(screen.queryByRole('button', { name: 'New flow' })).toBeNull();
  });

  it('tells a filter with no match from an empty list', async () => {
    await renderPage('/?q=zzz', { flows: FLOWS });
    expect(await screen.findByText('No flow matches the filters.')).toBeTruthy();
  });

  it('opens a flow when its row is clicked, New and Import open their pages', async () => {
    await renderPage();
    fireEvent.click(within(rowOf('big-orders')).getByText('Tell sales about big orders'));
    await waitFor(() => expect(fake.state.path).toBe('/id-big-orders'));
    fireEvent.click(within(await screen.findByTestId('later-page')).getByRole('link', { name: 'Back to the flows' }));
    fireEvent.click(await screen.findByRole('button', { name: 'New flow' }));
    await waitFor(() => expect(fake.state.path).toBe('/new'));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });
});

describe('what a row shows', () => {
  it('summarises the trigger: by hand, on an event, the cron text of a schedule', async () => {
    await renderPage();
    await screen.findByRole('link', { name: 'big-orders' });
    expect(within(rowOf('big-orders')).getByText('On store:order.created')).toBeTruthy();
    expect(within(rowOf('nightly-report')).getByText('0 2 * * *')).toBeTruthy();
    expect(within(rowOf('nightly-report')).getByText('Europe/Berlin')).toBeTruthy();
    expect(within(rowOf('nightly-report')).getByTitle('Time zone Europe/Berlin')).toBeTruthy();
    expect(within(rowOf('draft-only')).getByText('Run by hand')).toBeTruthy();
  });

  it('shows the trigger of a type it does not know, and of an event without a name', async () => {
    await renderPage('/', { flows: [flow('odd', { trigger: { type: 'webhook' } }), flow('any', { trigger: { type: 'trigger.event' } }), flow('bare', { trigger: undefined })] });
    await screen.findByRole('link', { name: 'odd' });
    expect(within(rowOf('odd')).getByText('webhook')).toBeTruthy();
    expect(within(rowOf('any')).getByText('On an event')).toBeTruthy();
    expect(within(rowOf('bare')).getByText('Run by hand')).toBeTruthy();
  });

  it('shows each state: enabled, disabled, draft only, missing, unpublished changes', async () => {
    await renderPage();
    await screen.findByRole('link', { name: 'big-orders' });
    expect(within(rowOf('big-orders')).getByText('Enabled')).toBeTruthy();
    expect(within(rowOf('nightly-report')).getByText('Disabled')).toBeTruthy();
    expect(within(rowOf('draft-only')).getByText('Draft only')).toBeTruthy();
    expect(within(rowOf('gone')).getByText('Missing')).toBeTruthy();
    expect(within(rowOf('edited')).getByText('Unpublished changes')).toBeTruthy();
    expect(within(rowOf('big-orders')).queryByText('Unpublished changes')).toBeNull();
    // a draft-only flow is not enabled even if its record says so
    cleanup();
    unmount?.();
    await renderPage('/', { flows: [flow('never', { enabled: true, publishedVersion: undefined, hasDraftChanges: true })] });
    await screen.findByRole('link', { name: 'never' });
    expect(within(rowOf('never')).getByText('Draft only')).toBeTruthy();
    expect(within(rowOf('never')).queryByText('Unpublished changes')).toBeNull();
  });

  it('shows the origin: Console, or "From <source>" with the detail as its tooltip', async () => {
    await renderPage();
    await screen.findByRole('link', { name: 'from-file' });
    expect(within(rowOf('big-orders')).getByText('Console')).toBeTruthy();
    const origin = within(rowOf('from-file')).getByText('From Files');
    expect(origin.closest('[title]')?.getAttribute('title')).toBe('flows/from-file.flow.yaml');
    cleanup();
    unmount?.();
    await renderPage('/', { flows: [flow('bare', { origin: 'code' })] });
    await screen.findByRole('link', { name: 'bare' });
    expect(within(rowOf('bare')).getByText('From code')).toBeTruthy();
  });

  it('shows the last run as a status badge with its time, or a dash', async () => {
    await renderPage();
    await screen.findByRole('link', { name: 'big-orders' });
    const ok = within(rowOf('big-orders')).getByText('Completed');
    expect(ok.parentElement?.querySelector('[title]')?.getAttribute('title')).toMatch(/2026|24/);
    expect(within(rowOf('nightly-report')).getByText('Failed')).toBeTruthy();
    expect(within(rowOf('draft-only')).getAllByText('—').length).toBeGreaterThan(0);
  });
});

describe('actions', () => {
  it('New, Import, Run, Enable and Delete are hidden without their permissions', async () => {
    await renderPage('/', {}, ['flows:read']);
    await screen.findByRole('link', { name: 'big-orders' });
    for (const name of ['New flow', 'Import', 'Run: big-orders', 'Disable: big-orders', 'Enable: nightly-report']) expect(screen.queryByRole('button', { name }), name).toBeNull();
    openMenu(rowOf('big-orders'));
    expect(screen.getByRole('menuitem', { name: 'Export' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Duplicate' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
  });

  it('each permission shows only its own actions', async () => {
    await renderPage('/', {}, ['flows:read', 'flows:run']);
    await screen.findByRole('link', { name: 'big-orders' });
    expect(screen.getByRole('button', { name: 'Run: big-orders' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Disable: big-orders' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New flow' })).toBeNull();
    cleanup();
    unmount?.();
    await renderPage('/', {}, ['flows:read', 'flows:publish']);
    await screen.findByRole('link', { name: 'big-orders' });
    expect(screen.getByRole('button', { name: 'Disable: big-orders' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Run: big-orders' })).toBeNull();
    cleanup();
    unmount?.();
    await renderPage('/', {}, ['flows:read', 'flows:edit']);
    await screen.findByRole('link', { name: 'big-orders' });
    expect(screen.getByRole('button', { name: 'New flow' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import' })).toBeTruthy();
    openMenu(rowOf('big-orders'));
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeTruthy();
  });

  it('Run opens the run dialog; Run in it posts the input, tells the run id and opens the run', async () => {
    const s = await renderPage();
    await screen.findByRole('link', { name: 'big-orders' });
    fireEvent.click(screen.getByRole('button', { name: 'Run: big-orders' }));
    await screen.findByRole('dialog');
    expect(posts(s, '/run')).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Run' }));
    await waitFor(() => expect(posts(s, '/run')).toHaveLength(1));
    expect(posts(s, '/run')[0]).toMatchObject({ path: '/api/v1/qcli/flows/id-big-orders/run', body: { input: {} } });
    await waitFor(() => expect(fake.state.notices.some(n => n.message === 'big-orders: run run-77 started' && n.kind === 'success')).toBe(true));
    await waitFor(() => expect(fake.state.path).toBe('/id-big-orders?run=run-77'));
  });

  it('Run is off for a flow that was never published when the viewer cannot edit, with the reason', async () => {
    await renderPage('/', {}, ['flows:read', 'flows:run']);
    await screen.findByRole('link', { name: 'draft-only' });
    const run = screen.getByRole('button', { name: 'Run: draft-only' }) as HTMLButtonElement;
    expect(run.disabled).toBe(true);
    expect(run.closest('[title]')?.getAttribute('title') ?? run.getAttribute('title')).toBe('Publish the flow first');
  });

  it('with flows:edit a flow never published can be run as its draft', async () => {
    const s = await renderPage();
    await screen.findByRole('link', { name: 'draft-only' });
    fireEvent.click(screen.getByRole('button', { name: 'Run: draft-only' }));
    await screen.findByRole('dialog');
    const draft = (await screen.findByLabelText('Run the draft instead of the published version')) as HTMLInputElement;
    expect(draft.checked).toBe(true);
    expect(draft.disabled).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Run' }));
    await waitFor(() => expect(posts(s, '/run')[0].body).toEqual({ input: {}, version: 'draft' }));
  });

  it('shows a refused run in the dialog, which stays open', async () => {
    await renderPage('/', { run: json({ error: 'flow_busy', message: 'The flow is busy' }, 409) });
    await screen.findByRole('link', { name: 'big-orders' });
    fireEvent.click(screen.getByRole('button', { name: 'Run: big-orders' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Run' }));
    expect(await screen.findByText('The flow is busy with another run: try again in a moment.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('Disable and Enable post to the flow; both are off for a draft-only flow with the reason', async () => {
    const s = await renderPage();
    await screen.findByRole('link', { name: 'big-orders' });
    fireEvent.click(screen.getByRole('button', { name: 'Disable: big-orders' }));
    await waitFor(() => expect(posts(s, '/disable')).toHaveLength(1));
    expect(posts(s, '/disable')[0].path).toBe('/api/v1/qcli/flows/id-big-orders/disable');
    expect(fake.state.notices.some(n => n.message === 'Disabled big-orders')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Enable: nightly-report' }));
    await waitFor(() => expect(posts(s, '/enable')).toHaveLength(1));
    expect(posts(s, '/enable')[0].path).toBe('/api/v1/qcli/flows/id-nightly-report/enable');
    const draft = screen.getByRole('button', { name: 'Enable: draft-only' }) as HTMLButtonElement;
    expect(draft.disabled).toBe(true);
    expect(draft.closest('[title]')?.getAttribute('title') ?? draft.getAttribute('title')).toBe('Publish the flow first');
    expect((screen.getByRole('button', { name: 'Enable: gone' }) as HTMLButtonElement).disabled).toBe(true);
  });

  describe('Duplicate', () => {
    async function open(s: Awaited<ReturnType<typeof renderPage>>, name = 'big-orders') {
      await screen.findByRole('link', { name });
      openMenu(rowOf(name));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
      return screen.findByRole('dialog');
    }

    it('asks the new name, checks it against the name pattern and keeps Save off while it is invalid', async () => {
      const s = await renderPage();
      const dialog = await open(s);
      const name = within(dialog).getByLabelText(/New name/) as HTMLInputElement;
      const submit = within(dialog).getByRole('button', { name: 'Duplicate' }) as HTMLButtonElement;
      expect(name.value).toBe('big-orders-copy');
      expect(submit.disabled).toBe(false);
      fireEvent.change(name, { target: { value: '' } });
      fireEvent.blur(name);
      expect(within(dialog).getByRole('alert').textContent).toBe('This field is required');
      for (const bad of ['', 'Big Orders', '1abc', 'a_b', 'a'.repeat(61)]) {
        fireEvent.change(name, { target: { value: bad } });
        expect(submit.disabled, `"${bad}"`).toBe(true);
      }
      fireEvent.change(name, { target: { value: 'Big' } });
      fireEvent.blur(name);
      expect(within(dialog).getByRole('alert').textContent).toContain('lower case letters');
      fireEvent.change(name, { target: { value: 'a'.repeat(60) } });
      expect(submit.disabled).toBe(false);
      expect(posts(s, '/duplicate')).toHaveLength(0);
    });

    it('sends the name and title, then tells and refreshes', async () => {
      const s = await renderPage();
      const dialog = await open(s);
      fireEvent.change(within(dialog).getByLabelText(/New name/), { target: { value: 'big-orders-eu' } });
      const before = lists(s).length;
      fireEvent.click(within(dialog).getByRole('button', { name: 'Duplicate' }));
      await waitFor(() => expect(posts(s, '/duplicate')).toHaveLength(1));
      expect(posts(s, '/duplicate')[0]).toMatchObject({ path: '/api/v1/qcli/flows/id-big-orders/duplicate', body: { name: 'big-orders-eu', title: 'Tell sales about big orders (copy)' } });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(fake.state.notices.some(n => n.message === 'Created big-orders-eu')).toBe(true);
      await waitFor(() => expect(lists(s).length).toBeGreaterThan(before));
    });

    it('shows a name that is taken under the field and keeps the dialog open', async () => {
      const s = await renderPage('/', { takenNames: ['taken'] });
      const dialog = await open(s);
      fireEvent.change(within(dialog).getByLabelText(/New name/), { target: { value: 'taken' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Duplicate' }));
      expect((await within(dialog).findByRole('alert')).textContent).toBe('A flow named taken already exists');
      expect(screen.getByRole('dialog')).toBeTruthy();
    });

    it('Cancel closes it without a request', async () => {
      const s = await renderPage();
      const dialog = await open(s);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(posts(s, '/duplicate')).toHaveLength(0);
    });
  });

  it('Export downloads <name>.flow.yaml from POST /yaml', async () => {
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => { created.push(blob); return 'blob:flow'; });
    URL.revokeObjectURL = vi.fn();
    let download = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { download = this.download; });
    const s = await renderPage();
    await screen.findByRole('link', { name: 'big-orders' });
    openMenu(rowOf('big-orders'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export' }));
    await waitFor(() => expect(download).toBe('big-orders.flow.yaml'));
    expect(posts(s, '/yaml')[0]).toMatchObject({ path: '/api/v1/qcli/flows/yaml', body: { ids: ['id-big-orders'] } });
    expect(await created[0].text()).toBe('name: big-orders\nsteps: []\n');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:flow');
  });

  describe('Delete', () => {
    const deletes = (s: Awaited<ReturnType<typeof renderPage>>) => s.calls.filter(c => c.method === 'DELETE');
    async function ask(s: Awaited<ReturnType<typeof renderPage>>, name = 'big-orders') {
      await screen.findByRole('link', { name });
      openMenu(rowOf(name));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
      return screen.findByRole('dialog');
    }

    it('asks first, then deletes', async () => {
      const s = await renderPage();
      const dialog = await ask(s);
      expect(dialog.textContent).toContain('Delete big-orders?');
      expect(deletes(s)).toHaveLength(0);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(deletes(s)).toHaveLength(1));
      expect(deletes(s)[0].path).toBe('/api/v1/qcli/flows/id-big-orders');
      await waitFor(() => expect(fake.state.notices.some(n => n.message === 'Deleted big-orders')).toBe(true));
    });

    it('does nothing when cancelled', async () => {
      const s = await renderPage();
      const dialog = await ask(s);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(deletes(s)).toHaveLength(0);
    });

    it('on has_active_runs offers "Delete and cancel runs", which deletes with ?force=true', async () => {
      const s = await renderPage('/', { activeRuns: true });
      const first = await ask(s);
      fireEvent.click(within(first).getByRole('button', { name: 'Delete' }));
      const second = await waitFor(() => {
        const d = screen.getByRole('dialog');
        expect(d.textContent).toContain('big-orders has active runs');
        return d;
      });
      expect(second.textContent).toContain('2 runs are active: run-1, run-2');
      expect(deletes(s).map(c => c.path)).toEqual(['/api/v1/qcli/flows/id-big-orders']);
      fireEvent.click(within(second).getByRole('button', { name: 'Delete and cancel runs' }));
      await waitFor(() => expect(deletes(s)).toHaveLength(2));
      expect(deletes(s)[1].path).toBe('/api/v1/qcli/flows/id-big-orders?force=true');
      await waitFor(() => expect(fake.state.notices.some(n => n.message === 'Deleted big-orders')).toBe(true));
    });

    it('leaves the flow when the second question is cancelled', async () => {
      const s = await renderPage('/', { activeRuns: true });
      const first = await ask(s);
      fireEvent.click(within(first).getByRole('button', { name: 'Delete' }));
      const second = await waitFor(() => {
        const d = screen.getByRole('dialog');
        expect(d.textContent).toContain('has active runs');
        return d;
      });
      fireEvent.click(within(second).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(deletes(s)).toHaveLength(1);
    });

    it('a flow from a source has no Delete', async () => {
      await renderPage();
      await screen.findByRole('link', { name: 'from-file' });
      openMenu(rowOf('from-file'));
      expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeTruthy();
      expect(screen.getByRole('menuitem', { name: 'Export' })).toBeTruthy();
      expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
    });
  });
});

describe('live', () => {
  it('refreshes on flow:* events, a burst once', async () => {
    const s = await renderPage();
    await screen.findByRole('link', { name: 'big-orders' });
    const before = lists(s).length;
    s.flows.push(flow('fresh-one'));
    act(() => {
      fake.emit({ type: 'flow:run-completed', data: {} });
      fake.emit({ type: 'flow:updated', data: {} });
      fake.emit({ type: 'flow:run-started', data: {} });
    });
    expect(lists(s)).toHaveLength(before);
    expect(await screen.findByRole('link', { name: 'fresh-one' }, { timeout: 3000 })).toBeTruthy();
    expect(lists(s)).toHaveLength(before + 1);
  });

  it('ignores other events', async () => {
    const s = await renderPage();
    await screen.findByRole('link', { name: 'big-orders' });
    const before = lists(s).length;
    act(() => fake.emit({ type: 'job:completed', data: {} }));
    await new Promise(r => setTimeout(r, 1300));
    expect(lists(s)).toHaveLength(before);
  });
});

describe('pages of later tasks', () => {
  it.each([
    ['/abc', '14'],
  ])('%s shows a notice, not a finished page', async (path, task) => {
    await renderPage(path);
    const notice = await screen.findByTestId('later-page');
    expect(notice.getAttribute('data-task')).toBe(task);
    expect(notice.textContent).toContain('Not available yet');
    fireEvent.click(within(notice).getByRole('link', { name: 'Back to the flows' }));
    await waitFor(() => expect(fake.state.path).toBe('/'));
  });
});
