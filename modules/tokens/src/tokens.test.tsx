// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { LOCALES, type ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { messages } from './messages';
import { fakeConsole, json, mountExtension, type FakeServer } from '@qodalis/console-kit/testing';

const DAY = 86_400_000;
const NOW = Date.now();
const TOKENS = [
  { id: 't1', name: 'ci', userId: 'u1', userName: 'root', createdAt: NOW - 30 * DAY, expiresAt: NOW - DAY, lastUsedAt: null, permissions: ['commands:execute'] },
  { id: 't2', name: 'link Qodalis CLI on Pixel 7', userId: 'u1', userName: 'root', createdAt: NOW - DAY, expiresAt: null, lastUsedAt: NOW - 60_000 },
];

const PERMISSIONS = '/api/v1/qcli/permissions';

let unmount: (() => void) | undefined;
let dashboard: ReturnType<typeof fakeConsole>;

async function renderPage(server: FakeServer, options: { permissions?: string[]; language?: string } = {}) {
  dashboard = fakeConsole('tokens', { server, ...options });
  unmount = await mountExtension(extension as ConsoleExtension, dashboard.context);
}

afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.unstubAllGlobals();
});

describe('TokensPage', () => {
  it('lists tokens, marks linked terminals and revokes one', async () => {
    let tokens = [...TOKENS];
    const calls: string[] = [];
    const server: FakeServer = async (input: string, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.startsWith(PERMISSIONS)) return json([]);
      if (init?.method === 'DELETE') {
        tokens = tokens.filter(t => !url.endsWith(`/${t.id}`));
        return new Response(null, { status: 204 });
      }
      return json(tokens);
    };
    await renderPage(server);

    expect(await screen.findByText('Qodalis CLI on Pixel 7')).toBeTruthy();
    expect(screen.getByText('Linked terminal')).toBeTruthy();
    expect(screen.getByText('Expired')).toBeTruthy();
    expect(screen.getByText('commands:execute')).toBeTruthy();
    expect(screen.getByText('2 tokens · 1 linked terminal')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Revoke link Qodalis CLI on Pixel 7' }));
    const dialog = screen.getByRole('dialog', { name: 'Revoke token' });
    expect(within(dialog).getByText(/Unlink Qodalis CLI on Pixel 7\?/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }));

    await waitFor(() => expect(screen.queryByText('Qodalis CLI on Pixel 7')).toBeNull());
    expect(calls).toContain('DELETE /api/v1/qcli/tokens/t2');
  });

  it('shows everyone’s tokens with their owner, and the server’s refusal', async () => {
    const server: FakeServer = async (input: string) =>
      String(input).startsWith(PERMISSIONS) ? json([]) : String(input).includes('all=true') ? json({ error: 'forbidden: missing permission tokens:read' }, 403) : json(TOKENS);
    await renderPage(server);

    await screen.findByText('ci');
    expect(screen.queryByText('Owner')).toBeNull();
    fireEvent.click(screen.getByLabelText('All users'));
    expect(await screen.findByText('Error: forbidden: missing permission tokens:read')).toBeTruthy();
  });

  it('creates a token, shows it once with a copy button and refreshes the list', async () => {
    let tokens = [TOKENS[0]];
    let posted: unknown = null;
    const server: FakeServer = async (input: string, init?: RequestInit) => {
      if (String(input).startsWith(PERMISSIONS)) return json({ error: 'Not Found' }, 404);
      if (init?.method === 'POST') {
        posted = JSON.parse(String(init.body));
        const apiToken = { id: 't3', name: 'deploy', userId: 'u1', userName: 'root', createdAt: NOW, expiresAt: NOW + 30 * DAY, lastUsedAt: null, permissions: ['commands:execute'] };
        tokens = [...tokens, apiToken];
        return json({ token: 'qcli_pat_secret', apiToken }, 201);
      }
      return json(tokens);
    };
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await renderPage(server);
    await screen.findByText('ci');

    fireEvent.click(screen.getByRole('button', { name: 'New token' }));
    const dialog = screen.getByRole('dialog', { name: 'New API token' });
    const create = within(dialog).getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    expect((within(dialog).getByLabelText('Expires in (days)') as HTMLInputElement).value).toBe('90');

    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'deploy' } });
    fireEvent.change(within(dialog).getByLabelText('Expires in (days)'), { target: { value: '400' } });
    expect(create.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Expires in (days)'), { target: { value: '30' } });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Selected' }));
    const select = await screen.findByRole('combobox', { name: 'Permissions' });
    await waitFor(() => expect(select.textContent).toContain('Type a permission'));
    fireEvent.click(select);
    for (const text of ['Commands:Execute']) {
      fireEvent.change(screen.getByRole('combobox', { name: 'Permissions: Search…' }), { target: { value: text } });
      fireEvent.click(screen.getByRole('option', { name: /Add/ }));
    }
    fireEvent.click(create);

    const shown = await screen.findByRole('dialog', { name: 'Token created' });
    expect(posted).toEqual({ name: 'deploy', expiresInDays: 30, permissions: ['commands:execute'] });
    expect((within(shown).getByLabelText('API token') as HTMLInputElement).value).toBe('qcli_pat_secret');
    expect(within(shown).getByText(/won’t be shown again/)).toBeTruthy();
    fireEvent.click(within(shown).getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith('qcli_pat_secret');
    expect(await within(shown).findByRole('button', { name: 'Copied' })).toBeTruthy();
    expect(await screen.findByText('deploy')).toBeTruthy();

    // Escape does not lose the token; Done closes
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Token created' })).toBeTruthy();
    fireEvent.click(within(shown).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.textContent).not.toContain('qcli_pat_secret');
  });

  it.each([
    [501, { error: 'API tokens are not available with external authentication' }, 'This server does not issue API tokens: sign-in is managed by the host application.'],
    [403, { error: 'forbidden: cannot grant users:write' }, 'Not allowed: forbidden: cannot grant users:write'],
    [409, { error: "token 'ci' already exists" }, "The token could not be created: token 'ci' already exists"],
  ])('shows the server’s refusal (%i)', async (status, body, message) => {
    const server: FakeServer = (input: string, init?: RequestInit) =>
      String(input).startsWith(PERMISSIONS) ? json([]) : init?.method === 'POST' ? json(body, status) : json(TOKENS);
    await renderPage(server);
    await screen.findByText('ci');

    fireEvent.click(screen.getByRole('button', { name: 'New token' }));
    const dialog = screen.getByRole('dialog', { name: 'New API token' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'ci' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe(message);
  });

  it('describes the permission chips from the server’s catalog and marks host tokens', async () => {
    const hostToken = { id: 't3', name: 'rates-free', userId: 'u1', userName: 'root', createdAt: NOW, expiresAt: null, lastUsedAt: null, audience: 'host', permissions: ['rates:read'] };
    const server: FakeServer = async (input: string) => String(input).startsWith(PERMISSIONS)
      ? json([{ name: 'commands:execute', description: 'Run commands on the server', group: 'Commands', surface: 'cli' }])
      : json([...TOKENS, hostToken]);
    await renderPage(server);

    await waitFor(() => expect(screen.getByText('commands:execute').getAttribute('title')).toBe('Run commands on the server'));
    expect(screen.getByText('rates:read').getAttribute('title')).toBeNull();
    const badge = screen.getByText('Host');
    expect(badge.closest('[title]')?.getAttribute('title')).toBe('Created by the host application; works only on its own API.');
    expect(screen.getAllByText('Host')).toHaveLength(1);
  });

  it('shows the chips without descriptions on a server without /permissions', async () => {
    const calls: string[] = [];
    const server: FakeServer = async (input: string) => {
      calls.push(String(input));
      return String(input).startsWith(PERMISSIONS) ? json({ error: 'Not Found' }, 404) : json(TOKENS);
    };
    await renderPage(server);

    await screen.findByText('commands:execute');
    await waitFor(() => expect(calls).toContain(PERMISSIONS));
    expect(screen.getByText('commands:execute').getAttribute('title')).toBeNull();
    expect(screen.queryByText('Host')).toBeNull();
  });

  it('keeps the chips plain when /permissions answers 401', async () => {
    const calls: string[] = [];
    const server: FakeServer = (input: string) => {
      calls.push(String(input));
      return String(input).startsWith(PERMISSIONS) ? json({ error: 'unauthorized' }, 401) : json(TOKENS);
    };
    await renderPage(server);
    await screen.findByText('commands:execute');
    await waitFor(() => expect(calls).toContain(PERMISSIONS));
    expect(screen.getByText('commands:execute').getAttribute('title')).toBeNull();
    // Asked quietly: the Console does not sign out over it
    expect(dashboard.state.requests.find(r => r.path === PERMISSIONS)).toMatchObject({ quiet: true });
  });

  it('offers everyone’s tokens only with tokens:read', async () => {
    await renderPage(() => json(TOKENS), { permissions: ['admin:access'] });
    await screen.findByText('ci');
    expect(screen.queryByLabelText('All users')).toBeNull();
    expect(dashboard.state.requests.some(r => r.path.includes('all=true'))).toBe(false);
  });

  it('keeps “all users” in the page’s query', async () => {
    await renderPage(path => json(String(path).includes('all=true') ? [...TOKENS, { ...TOKENS[0], id: 't9', name: 'other', userName: 'alice' }] : TOKENS));
    await screen.findByText('ci');
    fireEvent.click(screen.getByLabelText('All users'));
    expect(dashboard.state.path).toBe('/?all=true');
    expect(await screen.findByText('alice')).toBeTruthy();
  });

  it('shares its catalog with the new-token dialog', async () => {
    const calls: string[] = [];
    const server: FakeServer = async (input: string) => {
      calls.push(String(input));
      return String(input).startsWith(PERMISSIONS)
        ? json([{ name: 'commands:execute', description: 'Run commands on the server', group: 'Commands', surface: 'cli' }])
        : json(TOKENS);
    };
    await renderPage(server);
    await waitFor(() => expect(screen.getByText('commands:execute').getAttribute('title')).toBe('Run commands on the server'));

    fireEvent.click(screen.getByRole('button', { name: 'New token' }));
    const dialog = screen.getByRole('dialog', { name: 'New API token' });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Selected' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Permissions' }));
    expect(await screen.findByRole('option', { name: /Run commands on the server/ })).toBeTruthy();
    expect(calls.filter(c => c.startsWith(PERMISSIONS))).toHaveLength(1);
  });
});

describe('TokensPage usage column', () => {
  const days = (today: number, total: number) => Array.from({ length: 30 }, (_, i) => ({
    date: new Date(NOW - (29 - i) * DAY).toISOString().slice(0, 10),
    requests: i === 29 ? today : i === 0 ? total - today : 0,
  }));
  const usage = (today: number, total: number) => ({ today, last30Days: total, days: days(today, total) });

  const serve = (tokens: unknown[]): FakeServer => (input: string) => (String(input).startsWith(PERMISSIONS) ? json([]) : json(tokens));

  it('no usage → no Requests today column', async () => {
    await renderPage(serve(TOKENS));

    await screen.findByText('ci');
    expect(screen.queryByRole('columnheader', { name: /Requests today/ })).toBeNull();
  });

  it('usage → column with today\'s count and the 30-day tooltip', async () => {
    await renderPage(serve([{ ...TOKENS[0], usage: usage(1234, 5678) }]));

    await screen.findByText('ci');
    expect(screen.getByRole('columnheader', { name: /Requests today/ })).toBeTruthy();
    const today = screen.getByText('1,234');
    fireEvent.focus(today);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Last 30 days: 5,678');
  });

  it('mixed tokens (one without usage) → shows "–" for it', async () => {
    await renderPage(serve([{ ...TOKENS[0], usage: usage(12, 340) }, TOKENS[1]]));

    await screen.findByText('ci');
    const rows = screen.getAllByRole('row');
    const linked = rows.find(r => within(r).queryByText('Qodalis CLI on Pixel 7'))!;
    const ci = rows.find(r => within(r).queryByText('ci'))!;
    expect(within(ci).getByText('12')).toBeTruthy();
    expect(within(linked).getByText('–')).toBeTruthy();
  });

  it('the column is translated', async () => {
    await renderPage(serve([{ ...TOKENS[0], usage: usage(3, 9) }]), { language: 'de' });

    await screen.findByText('ci');
    expect(screen.getByRole('columnheader', { name: /Anfragen heute/ })).toBeTruthy();
    fireEvent.focus(screen.getByText('3'));
    expect((await screen.findByRole('tooltip')).textContent).toBe('Letzte 30 Tage: 9');
  });
});

describe('tokens messages', () => {
  it('translate every English text in the 10 other languages', () => {
    const en = Object.keys(messages.tokens.en);
    const base = (key: string) => key.replace(/_(zero|one|two|few|many|other)$/, '');
    for (const { code } of LOCALES.filter(l => l.code !== 'en')) {
      const own = messages.tokens[code as Exclude<typeof code, 'en'>] ?? {};
      const missing = en.filter(key => !(key in own) && !(base(key) !== key && `${base(key)}_other` in own));
      expect({ code, missing }).toEqual({ code, missing: [] });
    }
  });
});

describe('TokensPage loading and failures', () => {
  it('shows a table skeleton until the tokens arrive', async () => {
    let answer!: (r: Response) => void;
    await renderPage(async url => (String(url).startsWith(PERMISSIONS) ? json([]) : new Promise<Response>(r => { answer = r; })));

    const skeleton = screen.getByText('Loading tokens…').closest('[role=status]')!;
    expect(skeleton.querySelectorAll(':scope > div')).toHaveLength(5);
    answer(json(TOKENS));
    expect(await screen.findByText('Qodalis CLI on Pixel 7')).toBeTruthy();
    expect(screen.queryByText('Loading tokens…')).toBeNull();
  });

  it('shows a failed list with Retry, and Retry loads it', async () => {
    let fail = true;
    await renderPage(async url => {
      if (String(url).startsWith(PERMISSIONS)) return json([]);
      return fail ? json({ error: 'token store offline' }, 500) : json(TOKENS);
    });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('token store offline');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Qodalis CLI on Pixel 7')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when there are no tokens', async () => {
    await renderPage(async () => json([]));
    expect(await screen.findByText('There are no API tokens.')).toBeTruthy();
  });
});

describe('TokensPage long permission lists', () => {
  const MANY = ['commands:execute', 'jobs:read', 'jobs:run', 'logs:read', 'config:read', 'config:write', 'users:read', 'files:read', 'files:write', 'audit:read', 'tokens:read', 'data:query'];
  const server: FakeServer = async (input: string) => String(input).startsWith(PERMISSIONS)
    ? json([{ name: 'jobs:read', description: 'See jobs', group: 'Jobs', surface: 'cli' }])
    : json([{ ...TOKENS[0], name: 'deploy', permissions: MANY }, TOKENS[1]]);

  it('shows three permissions, +9 more opens “Permissions of token deploy” with all twelve, searchable', async () => {
    await renderPage(server);
    const row = (await screen.findByText('deploy')).closest('tr')!;
    expect(within(row).getByText('jobs:run')).toBeTruthy();
    expect(within(row).queryByText('logs:read')).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: '+9 more' }));
    const dialog = screen.getByRole('dialog', { name: 'Permissions of token deploy' });
    expect(within(dialog).getAllByRole('listitem').map(li => li.textContent)).toEqual(MANY);
    await waitFor(() => expect(within(dialog).getByText('jobs:read').getAttribute('title')).toBe('See jobs'));
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'files' } });
    expect(within(dialog).getAllByRole('listitem').map(li => li.textContent)).toEqual(['files:read', 'files:write']);
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]);
    expect(screen.queryByRole('dialog')).toBeNull();
    // A token without its own permissions still says it has them all
    expect(screen.getByText('All of the owner’s permissions')).toBeTruthy();
  });
});

describe('Pagination on every list', () => {
  const pad = (i: number) => String(i).padStart(2, '0');
  const many = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `t${i + 1}`, name: `token-${pad(i + 1)}`, userId: 'u1', userName: 'root', createdAt: NOW - (i + 1) * 1000, expiresAt: null, lastUsedAt: null }));
  /** The tokens API of the Node server: `page`, `size`, `q`, `user`, newest first, `{ items, total }`; the plain list without `page`, or always with `legacy`. */
  function pagedServer(tokens: ReturnType<typeof many>, calls: URLSearchParams[], legacy = false): FakeServer {
    return async (input: string) => {
      const url = new URL(String(input), 'http://x');
      if (url.pathname.startsWith(PERMISSIONS)) return json([]);
      calls.push(url.searchParams);
      const q = url.searchParams.get('q')?.toLowerCase();
      const found = tokens.filter(t => !q || t.name.includes(q) || t.userName.includes(q)).sort((a, b) => b.createdAt - a.createdAt);
      if (legacy || !url.searchParams.get('page')) return json(found);
      const size = Number(url.searchParams.get('size'));
      const page = Number(url.searchParams.get('page'));
      return json({ items: found.slice((page - 1) * size, page * size), total: found.length });
    };
  }
  const nextPage = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));

  it('asks for page 1 of 20, pages on the pager and keeps page and size in the URL', async () => {
    const calls: URLSearchParams[] = [];
    await renderPage(pagedServer(many(45), calls));
    expect(await screen.findByText('token-01')).toBeTruthy();
    expect(screen.queryByText('token-21')).toBeNull();
    expect([calls[0].get('page'), calls[0].get('size')]).toEqual(['1', '20']);
    expect(screen.getByText('45 tokens')).toBeTruthy();
    nextPage();
    expect(await screen.findByText('token-21')).toBeTruthy();
    expect(dashboard.state.path).toBe('/?page=2');
    expect(calls.at(-1)!.get('page')).toBe('2');
    fireEvent.click(screen.getByRole('combobox', { name: 'Rows per page' }));
    expect(screen.queryByRole('option', { name: '200' })).toBeNull();
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(dashboard.state.path).toBe('/?size=50'));
    expect(await screen.findByText('token-45')).toBeTruthy();
  });

  it('sends the search and “all users” to the server and starts from the first page', async () => {
    const calls: URLSearchParams[] = [];
    await renderPage(pagedServer(many(45), calls), { permissions: ['*'] });
    await screen.findByText('token-01');
    nextPage();
    await screen.findByText('token-21');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'token-3' } });
    await waitFor(() => expect(dashboard.state.path).toBe('/?q=token-3'));
    expect(await screen.findByText('token-30')).toBeTruthy();
    expect(screen.queryByText('token-01')).toBeNull();
    expect([calls.at(-1)!.get('q'), calls.at(-1)!.get('page')]).toEqual(['token-3', '1']);
    fireEvent.click(screen.getByLabelText('All users'));
    await waitFor(() => expect(dashboard.state.path).toBe('/?q=token-3&all=true'));
    await waitFor(() => expect(calls.at(-1)!.get('all')).toBe('true'));
    expect(calls.at(-1)!.get('page')).toBe('1');
  });

  it('a page past the end moves back to the last page', async () => {
    dashboard = fakeConsole('tokens', { server: pagedServer(many(45), []), path: '/?page=9' });
    unmount = await mountExtension(extension as ConsoleExtension, dashboard.context);
    expect(await screen.findByText('token-41')).toBeTruthy();
    expect(dashboard.state.path).toBe('/?page=3');
  });

  it('an old server’s plain list is searched and paged in the browser', async () => {
    await renderPage(pagedServer(many(45), [], true));
    expect(await screen.findByText('token-01')).toBeTruthy();
    expect(screen.queryByText('token-21')).toBeNull();
    expect(screen.getByText('45 tokens')).toBeTruthy();
    nextPage();
    expect(await screen.findByText('token-21')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'token-4' } });
    expect(await screen.findByText('6 tokens')).toBeTruthy();
    expect(screen.queryByText('token-21')).toBeNull();
  });

  it('shows no pager when everything fits, and says so when the search finds nothing', async () => {
    await renderPage(pagedServer(many(3), []));
    expect(await screen.findByText('token-01')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
    expect(await screen.findByText('Nothing matches the search.')).toBeTruthy();
  });
});
