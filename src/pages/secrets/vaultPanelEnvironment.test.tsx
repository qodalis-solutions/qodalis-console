// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption } from '@qodalis/console-kit/testing';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { ACCESS, BASE, PASSWORD_PATH, VERSIONS, callsTo, calls, fullServer, item, mountVault, param, serveVault } from './vaultTestSupport';
import type { Call } from './vaultTestSupport';

let permissions = ['*'];
const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});
vi.mock('@qodalis/console-kit', async importOriginal => {
  const original = await importOriginal<typeof import('@qodalis/console-kit')>();
  return { ...original, CodeEditor: ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => <textarea aria-label={label} value={value} onChange={e => onChange(e.target.value)} /> };
});

beforeEach(() => {
  permissions = ['*'];
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const NAME = 'prod/db/password';
const envOf = (c: Call) => param(c, 'env');
type Routes = Record<string, (call: Call) => Response>;

/**
 * A server whose `prod/db/password` has a value of its own in `dev` (version 3) and a base value (version 5). The `state` moves
 * as the page writes, so a reload shows what the write made.
 */
function server(opts: { own?: boolean; extra?: Routes } = {}) {
  const own = opts.own ?? true;
  const state = { devVersion: 3, baseVersion: 5 };
  serveVault(fullServer({
    [`GET ${PASSWORD_PATH}`]: c => json(envOf(c)
      ? { ...item({ version: own ? state.devVersion : state.baseVersion }), ...(own ? { environment: envOf(c) } : { fallback: true }), usedBy: [] }
      : { ...item({ version: state.baseVersion }), environments: ['dev'], usedBy: [] }),
    [`GET ${PASSWORD_PATH}/-/versions`]: () => json({ items: VERSIONS, total: 3 }),
    [`POST ${PASSWORD_PATH}/-/reveal`]: () => json({ value: 'hunter2-secret' }),
    [`POST ${PASSWORD_PATH}/-/versions/2/reveal`]: () => json({ value: 'old-secret-2' }),
    [`POST ${PASSWORD_PATH}/-/versions/2/restore`]: () => { state.devVersion += 1; return json(item()); },
    [`DELETE ${PASSWORD_PATH}/-/versions/2`]: () => json({ deleted: true }),
    [`POST ${PASSWORD_PATH}/-/rotate`]: () => { state.devVersion += 1; return json(item()); },
    [`PUT ${PASSWORD_PATH}`]: () => { state.devVersion += 1; return json(item()); },
    [`DELETE ${PASSWORD_PATH}`]: () => json({ deleted: true }),
    [`PUT ${PASSWORD_PATH}/-/rules`]: () => json(item()),
    ...opts.extra,
  }));
}
const openPanel = async (query = 'env=dev', tab?: string) => {
  await mountVault(`/secrets?${query}&secret=${encodeURIComponent(NAME)}${tab ? `&tab=${tab}` : ''}`);
  return screen.findByRole('complementary', { name: NAME });
};
const confirmIn = async (title: string, button: string) => {
  const dialog = await screen.findByRole('dialog', { name: title });
  fireEvent.click(within(dialog).getByRole('button', { name: button }));
};
/** The Rotate dialog of a login: a field to change, then the button. */
const submitRotate = async () => {
  const dialog = await screen.findByRole('dialog', { name: `Rotate ${NAME}` });
  fireEvent.change(within(dialog).getByLabelText(/^Field/), { target: { value: 'password' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Rotate' }));
  await waitFor(() => expect(callsTo('POST', `${PASSWORD_PATH}/-/rotate`)).toHaveLength(1));
};
const lastOf = (method: string, path: string) => callsTo(method, path).at(-1)!;

describe('Every call of the secret panel on an environment record names the environment', () => {
  it('reads the record, the versions and the activity of the environment', async () => {
    server();
    const panel = await openPanel('env=dev', 'versions');
    await within(panel).findByRole('list', { name: 'Versions' });
    expect(envOf(lastOf('GET', PASSWORD_PATH))).toBe('dev');
    expect(envOf(lastOf('GET', `${PASSWORD_PATH}/-/versions`))).toBe('dev');
    fireEvent.click(within(panel).getByRole('tab', { name: 'Activity' }));
    await waitFor(() => expect(callsTo('GET', `${PASSWORD_PATH}/-/activity`)).toHaveLength(1));
    expect(envOf(lastOf('GET', `${PASSWORD_PATH}/-/activity`))).toBe('dev');
  });

  it('reveals a field and a version of the environment', async () => {
    server();
    const panel = await openPanel();
    fireEvent.click(await within(panel).findByRole('button', { name: 'Reveal password' }));
    await waitFor(() => expect(callsTo('POST', `${PASSWORD_PATH}/-/reveal`)).toHaveLength(1));
    expect(envOf(lastOf('POST', `${PASSWORD_PATH}/-/reveal`))).toBe('dev');
    fireEvent.click(within(panel).getByRole('tab', { name: 'Versions' }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Reveal password of version 2' }));
    await waitFor(() => expect(callsTo('POST', `${PASSWORD_PATH}/-/versions/2/reveal`)).toHaveLength(1));
    expect(envOf(lastOf('POST', `${PASSWORD_PATH}/-/versions/2/reveal`))).toBe('dev');
  });

  it('restores a version of the environment', async () => {
    server();
    const panel = await openPanel('env=dev', 'versions');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Restore version 2' }));
    await confirmIn('Restore version 2?', 'Restore');
    await waitFor(() => expect(callsTo('POST', `${PASSWORD_PATH}/-/versions/2/restore`)).toHaveLength(1));
    expect(envOf(lastOf('POST', `${PASSWORD_PATH}/-/versions/2/restore`))).toBe('dev');
  });

  it('deletes a version of the environment, never the base secret\'s', async () => {
    server();
    const panel = await openPanel('env=dev', 'versions');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Delete version 2' }));
    await confirmIn('Delete version 2?', 'Delete');
    await waitFor(() => expect(callsTo('DELETE', `${PASSWORD_PATH}/-/versions/2`)).toHaveLength(1));
    expect(envOf(lastOf('DELETE', `${PASSWORD_PATH}/-/versions/2`))).toBe('dev');
  });

  it('rotates the value of the environment', async () => {
    server();
    const panel = await openPanel();
    fireEvent.click(await within(panel).findByRole('button', { name: 'Rotate' }));
    await submitRotate();
    expect(envOf(lastOf('POST', `${PASSWORD_PATH}/-/rotate`))).toBe('dev');
  });

  it('edits the record of the environment, with its version', async () => {
    server();
    const panel = await openPanel();
    fireEvent.click(await within(panel).findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: `Edit ${NAME}` });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.change(await within(dialog).findByLabelText(/^Description/), { target: { value: 'for dev' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('PUT', PASSWORD_PATH)).toHaveLength(1));
    expect(envOf(lastOf('PUT', PASSWORD_PATH))).toBe('dev');
    expect((lastOf('PUT', PASSWORD_PATH).body as { expectedVersion?: number }).expectedVersion).toBe(3);
  });

  it('deletes the record of the environment', async () => {
    server();
    const panel = await openPanel();
    fireEvent.click(await within(panel).findByRole('button', { name: 'Delete' }));
    await confirmIn(`Delete secret ${NAME}?`, 'Delete');
    await waitFor(() => expect(callsTo('DELETE', PASSWORD_PATH)).toHaveLength(1));
    expect(envOf(lastOf('DELETE', PASSWORD_PATH))).toBe('dev');
  });

  it('reads and sets the rules of the secret without an environment: they belong to the secret, the server refuses one', async () => {
    server({ extra: { [`GET ${PASSWORD_PATH}/-/access`]: () => json(ACCESS) } });
    const panel = await openPanel('env=dev', 'access');
    await within(panel).findByRole('group', { name: 'Rule 1' });
    expect(envOf(lastOf('GET', `${PASSWORD_PATH}/-/access`))).toBeNull();
    fireEvent.click(within(panel).getByRole('switch', { name: 'Inherit rules from the folders above' }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Save rules' }));
    await waitFor(() => expect(callsTo('PUT', `${PASSWORD_PATH}/-/rules`)).toHaveLength(1));
    expect(envOf(lastOf('PUT', `${PASSWORD_PATH}/-/rules`))).toBeNull();
  });
});

describe('The wizard writes the record it says it writes, with that record\'s version', () => {
  const edit = async (override: boolean | null) => {
    const panel = await openPanel('env=dev');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: `Edit ${NAME}` });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    const box = await within(dialog).findByRole('checkbox', { name: 'Override for this environment (dev)' }) as HTMLInputElement;
    if (override !== null && box.checked !== override) fireEvent.click(box);
    fireEvent.change(within(dialog).getByLabelText(/^Description/), { target: { value: 'changed' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('PUT', PASSWORD_PATH)).toHaveLength(1));
    return lastOf('PUT', PASSWORD_PATH);
  };
  const expected = (c: Call) => (c.body as { expectedVersion?: number }).expectedVersion;

  it('the base value on screen, "override" ticked: creates the environment\'s value, which must not exist yet (version 0), not the base\'s version', async () => {
    server({ own: false });
    const put = await edit(true);
    expect(envOf(put)).toBe('dev');
    expect(expected(put)).toBe(0);
  });

  it('the base value on screen, "override" unticked: writes the base with the base\'s version', async () => {
    server({ own: false });
    const put = await edit(false);
    expect(envOf(put)).toBeNull();
    expect(expected(put)).toBe(5);
  });

  it('the environment\'s own value on screen, "override" ticked: writes it with its version', async () => {
    server({ own: true });
    const put = await edit(true);
    expect(envOf(put)).toBe('dev');
    expect(expected(put)).toBe(3);
  });

  it('the environment\'s own value on screen, "override" unticked: writes the base with the base\'s version (read now), not the environment\'s', async () => {
    server({ own: true });
    const put = await edit(false);
    expect(envOf(put)).toBeNull();
    expect(expected(put)).toBe(5);
  });
});

describe('A revealed value is hidden when the secret changes or the panel moves', () => {
  const reveal = async (panel: HTMLElement) => {
    fireEvent.click(await within(panel).findByRole('button', { name: 'Reveal password' }));
    await within(panel).findByText('hunter2-secret');
  };
  const masked = (panel: HTMLElement) => waitFor(() => {
    expect(within(panel).queryByText('hunter2-secret')).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Reveal password' })).toBeTruthy();
  });

  it('after Rotate', async () => {
    server();
    const panel = await openPanel();
    await reveal(panel);
    fireEvent.click(within(panel).getByRole('button', { name: 'Rotate' }));
    await submitRotate();
    await masked(panel);
  });

  it('after Edit', async () => {
    server();
    const panel = await openPanel();
    await reveal(panel);
    fireEvent.click(within(panel).getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: `Edit ${NAME}` });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.change(await within(dialog).findByLabelText(/^Description/), { target: { value: 'x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('PUT', PASSWORD_PATH)).toHaveLength(1));
    await masked(panel);
  });

  it('after a version is restored (the value of the Value tab and a revealed version)', async () => {
    server();
    const panel = await openPanel('env=dev', 'versions');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Reveal password of version 2' }));
    await within(panel).findByText('old-secret-2');
    fireEvent.click(within(panel).getByRole('button', { name: 'Restore version 2' }));
    await confirmIn('Restore version 2?', 'Restore');
    await waitFor(() => expect(callsTo('POST', `${PASSWORD_PATH}/-/versions/2/restore`)).toHaveLength(1));
    await waitFor(() => expect(within(panel).queryByText('old-secret-2')).toBeNull());
  });

  it('after a version is deleted', async () => {
    server();
    const panel = await openPanel('env=dev', 'versions');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Reveal password of version 1' }).catch(() => within(panel).findByRole('button', { name: 'Reveal password of version 2' })));
    await within(panel).findByText('old-secret-2');
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete version 2' }));
    await confirmIn('Delete version 2?', 'Delete');
    await waitFor(() => expect(callsTo('DELETE', `${PASSWORD_PATH}/-/versions/2`)).toHaveLength(1));
    await waitFor(() => expect(within(panel).queryByText('old-secret-2')).toBeNull());
  });

  it('when another environment is chosen', async () => {
    server();
    const panel = await openPanel();
    await reveal(panel);
    await chooseOption('Environment', /^prod/);
    await masked(panel);
  });

  it('when the tab changes and comes back', async () => {
    server();
    const panel = await openPanel();
    await reveal(panel);
    fireEvent.click(within(panel).getByRole('tab', { name: 'Versions' }));
    fireEvent.click(within(panel).getByRole('tab', { name: 'Value' }));
    await masked(panel);
  });

  it('when the panel closes and opens again, and when another secret is opened', async () => {
    server({ extra: { [`GET ${BASE}/prod/api-key`]: () => json({ ...item({ name: 'prod/api-key', type: 'text', fields: [] }), usedBy: [] }) } });
    const panel = await openPanel();
    await reveal(panel);
    fireEvent.click(within(panel).getByRole('button', { name: /^Close/ }));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: NAME })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'password' }));
    const again = await screen.findByRole('complementary', { name: NAME });
    await masked(again);
  });
});

describe('The tabs and the list follow a change made from the header or the Versions tab', () => {
  const rotate = async (panel: HTMLElement) => {
    fireEvent.click(within(panel).getByRole('button', { name: 'Rotate' }));
    await submitRotate();
  };
  const before = (route: string) => callsTo('GET', route).length;

  it('the Versions tab loads again after Rotate', async () => {
    server();
    const panel = await openPanel('env=dev', 'versions');
    await within(panel).findByRole('list', { name: 'Versions' });
    const n = before(`${PASSWORD_PATH}/-/versions`);
    await rotate(panel);
    await waitFor(() => expect(callsTo('GET', `${PASSWORD_PATH}/-/versions`).length).toBeGreaterThan(n));
  });

  it('the Activity tab loads again after Rotate', async () => {
    server();
    const panel = await openPanel('env=dev', 'activity');
    await waitFor(() => expect(before(`${PASSWORD_PATH}/-/activity`)).toBe(1));
    await rotate(panel);
    await waitFor(() => expect(before(`${PASSWORD_PATH}/-/activity`)).toBeGreaterThan(1));
  });

  it('the Access tab loads again after Rotate', async () => {
    server({ extra: { [`GET ${PASSWORD_PATH}/-/access`]: () => json(ACCESS) } });
    const panel = await openPanel('env=dev', 'access');
    await within(panel).findByRole('group', { name: 'Rule 1' });
    const n = before(`${PASSWORD_PATH}/-/access`);
    await rotate(panel);
    await waitFor(() => expect(before(`${PASSWORD_PATH}/-/access`)).toBeGreaterThan(n));
  });

  it('the list and the counters load again after a version is deleted', async () => {
    server();
    const panel = await openPanel('env=dev', 'versions');
    const lists = calls.filter(c => c.method === 'GET' && c.path.split('?')[0] === BASE).length;
    const overviews = before(`${BASE}/overview`);
    fireEvent.click(await within(panel).findByRole('button', { name: 'Delete version 2' }));
    await confirmIn('Delete version 2?', 'Delete');
    await waitFor(() => expect(callsTo('DELETE', `${PASSWORD_PATH}/-/versions/2`)).toHaveLength(1));
    await waitFor(() => expect(calls.filter(c => c.method === 'GET' && c.path.split('?')[0] === BASE).length).toBeGreaterThan(lists));
    expect(before(`${BASE}/overview`)).toBeGreaterThan(overviews);
  });

  it('the list and the counters load again after the rules change', async () => {
    server({ extra: { [`GET ${PASSWORD_PATH}/-/access`]: () => json(ACCESS) } });
    const panel = await openPanel('env=dev', 'access');
    await within(panel).findByRole('group', { name: 'Rule 1' });
    const overviews = before(`${BASE}/overview`);
    fireEvent.click(within(panel).getByRole('switch', { name: 'Inherit rules from the folders above' }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Save rules' }));
    await waitFor(() => expect(callsTo('PUT', `${PASSWORD_PATH}/-/rules`)).toHaveLength(1));
    await waitFor(() => expect(before(`${BASE}/overview`)).toBeGreaterThan(overviews));
  });
});
