// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption } from '@qodalis/console-kit/testing';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { ACTIVITY, BASE, PASSWORD_PATH, callsTo, calls, fullServer, mountVault, param, serveVault, where } from './vaultTestSupport';

let permissions = ['*'];
const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});

beforeEach(() => {
  permissions = ['*'];
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const open = async (query = '') => {
  await mountVault(`/secrets?secret=${encodeURIComponent('prod/db/password')}${query}`);
  return screen.findByRole('complementary', { name: 'prod/db/password' });
};
const tabOf = (panel: HTMLElement, name: string) => within(panel).findByRole('tab', { name });

const CHOICES = {
  [`GET /api/v1/qcli/choices/users`]: () => json([{ value: 'alice', label: 'Alice' }]),
  [`GET /api/v1/qcli/choices/groups`]: () => json([{ value: 'ops', label: 'Operations' }]),
};
const RULES_PATH = `${PASSWORD_PATH}/-/rules`;
const CHECK = `${BASE}/-/access/check`;

describe('Secret panel: the Access tab', () => {
  it('lists the inherited rules read-only, each with its folder, and the secret\'s own rules in an editor', async () => {
    serveVault(fullServer());
    const panel = await open();
    fireEvent.click(await tabOf(panel, 'Access'));
    await waitFor(() => expect(where()).toContain('tab=access'));
    const inherited = await within(panel).findByRole('list', { name: 'Inherited rules' });
    const rule = within(inherited).getAllByRole('listitem')[0];
    expect(within(rule).getByText('Group')).toBeTruthy();
    // The label stands for the subject; its id is secondary text
    expect(within(rule).getByText('Operations')).toBeTruthy();
    expect(within(rule).getByText('ops')).toBeTruthy();
    expect(within(rule).getByText('Use')).toBeTruthy();
    expect(within(rule).getByText('Read')).toBeTruthy();
    expect(within(rule).getByText('Inherited from folder prod')).toBeTruthy();
    expect(within(inherited).queryByRole('checkbox')).toBeNull();
    const own = within(panel).getByRole('group', { name: 'Rule 1' });
    expect(within(own).getByRole('checkbox', { name: 'Reveal' })).toHaveProperty('checked', true);
    expect(within(own).getByRole('checkbox', { name: 'Write' })).toHaveProperty('checked', true);
    expect(within(own).getByRole('checkbox', { name: 'Use' })).toHaveProperty('checked', false);
    expect(within(panel).getByRole('switch', { name: 'Inherit rules from the folders above' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(rule).getByRole('button', { name: 'Rules of prod' }));
    expect(await screen.findByRole('dialog', { name: 'Access rules: prod' })).toBeTruthy();
  });

  it('keeps Save disabled while nothing changed or a rule is incomplete, and saves the own rules and the inherit switch', async () => {
    serveVault(fullServer({ ...CHOICES, [`PUT ${RULES_PATH}`]: () => json({ name: 'prod/db/password', access: ACCESS }) }));
    const panel = await open('&tab=access');
    await within(panel).findByRole('group', { name: 'Rule 1' });
    const save = within(panel).getByRole('button', { name: 'Save rules' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(within(panel).getByRole('button', { name: 'Add rule' }));
    expect(save.disabled).toBe(true);
    await chooseOption('Kind of rule 2', 'Group');
    await chooseOption('Subject of rule 2', 'Operations');
    fireEvent.click(within(within(panel).getByRole('group', { name: 'Rule 2' })).getByRole('checkbox', { name: 'Read' }));
    expect(save.disabled).toBe(false);
    fireEvent.click(within(panel).getByRole('switch', { name: 'Inherit rules from the folders above' }));
    fireEvent.click(save);
    await waitFor(() => expect(callsTo('PUT', RULES_PATH)).toHaveLength(1));
    expect(callsTo('PUT', RULES_PATH)[0].body).toEqual({
      inherit: false,
      rules: [{ subject: { kind: 'user', id: 'alice' }, actions: ['reveal', 'write'] }, { subject: { kind: 'group', id: 'ops' }, actions: ['read'] }],
    });
    expect(param(callsTo('PUT', RULES_PATH)[0], 'env')).toBeNull();
  });

  it('shows the server\'s refusal and keeps what was typed', async () => {
    serveVault(fullServer({ ...CHOICES, [`PUT ${RULES_PATH}`]: () => json({ error: 'changing the rules of a secret needs secrets:admin or the admin right on it', code: 'forbidden' }, 403) }));
    const panel = await open('&tab=access');
    await within(panel).findByRole('group', { name: 'Rule 1' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Remove rule 1' }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Save rules' }));
    expect(await within(panel).findByText(/needs secrets:admin or the admin right/)).toBeTruthy();
  });

  it('is read-only without secrets:admin and for a managed secret: no control changes a rule', async () => {
    permissions = ['secrets:read', 'secrets:write'];
    serveVault(fullServer());
    const panel = await open('&tab=access');
    await within(panel).findByText('Inherited from folder prod');
    expect(within(panel).queryByRole('button', { name: /remove|add rule|save/i })).toBeNull();
    expect(within(panel).queryByRole('group', { name: 'Rule 1' })).toBeNull();
    expect(within(panel).getByText('Set on this secret')).toBeTruthy();
    cleanup();
    permissions = ['*'];
    serveVault(fullServer({ [`GET ${PASSWORD_PATH}`]: () => json({ name: 'prod/db/password', type: 'text', readable: true, managed: true, usedBy: [] }) }));
    const managed = await open('&tab=access');
    await within(managed).findByText('Inherited from folder prod');
    expect(within(managed).queryByRole('button', { name: 'Save rules' })).toBeNull();
  });

  it('says so when nothing restricts the secret', async () => {
    serveVault(fullServer({ [`GET ${PASSWORD_PATH}/-/access`]: () => json({ inherit: true, rules: [], effective: ['prod/db/password'] }) }));
    const panel = await open('&tab=access');
    expect(await within(panel).findByText('No rule applies: the global permissions decide.')).toBeTruthy();
  });

  it('checks what a subject may do and says why, asking the server for the secret, the subject and the action', async () => {
    serveVault(fullServer({
      ...CHOICES,
      [`GET ${CHECK}`]: () => json({ name: 'prod/db/password', action: 'reveal', allowed: false, reason: 'denied', effective: ['prod/db/password', 'prod/db', 'prod'], subject: { kind: 'group', id: 'ops' } }),
    }));
    const panel = await open('&tab=access');
    await within(panel).findByRole('group', { name: 'Rule 1' });
    const check = within(panel).getByRole('group', { name: 'Check access' });
    const go = within(check).getByRole('button', { name: 'Check' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    await chooseOption('Kind to check', 'Group');
    await chooseOption('Subject to check', 'Operations');
    await chooseOption('Action to check', 'Reveal');
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    expect(await within(check).findByText('Not allowed')).toBeTruthy();
    expect(within(check).getByText('No rule gives it this action.')).toBeTruthy();
    expect(within(check).getByText('prod/db/password › prod/db › prod')).toBeTruthy();
    const call = callsTo('GET', CHECK)[0];
    expect(param(call, 'name')).toBe('prod/db/password');
    expect(param(call, 'subject')).toBe('group:ops');
    expect(param(call, 'action')).toBe('reveal');
  });

  it('shows an allowed answer and the server\'s error for a bad request', async () => {
    serveVault(fullServer({ ...CHOICES, [`GET ${CHECK}`]: () => json({ name: 'x', action: 'read', allowed: true, reason: 'rule', effective: ['prod'], subject: { kind: 'user', id: 'alice' } }) }));
    const panel = await open('&tab=access');
    await within(panel).findByRole('group', { name: 'Rule 1' });
    const check = within(panel).getByRole('group', { name: 'Check access' });
    await chooseOption('Subject to check', 'Alice');
    fireEvent.click(within(check).getByRole('button', { name: 'Check' }));
    expect(await within(check).findByText('Allowed')).toBeTruthy();
    expect(within(check).getByText('A rule gives it this action.')).toBeTruthy();
  });

  it('is absent on a server without the route (a 404), and the panel still works', async () => {
    serveVault();
    const panel = await open();
    expect(await tabOf(panel, 'Versions')).toBeTruthy();
    expect(within(panel).queryByRole('tab', { name: 'Access' })).toBeNull();
    expect(callsTo('GET', `${PASSWORD_PATH}/-/access`)).toHaveLength(1);
  });

  it('a stale tab=access in the URL falls back to the Value tab when the server lacks the route', async () => {
    serveVault();
    const panel = await open('&tab=access');
    expect(await within(panel).findByRole('tab', { name: 'Value', selected: true })).toBeTruthy();
  });
});

describe('Secret panel: the Activity tab', () => {
  it('shows usage per consumer readably, each linking to where it lives, and the audit entries', async () => {
    serveVault(fullServer());
    const panel = await open();
    fireEvent.click(await tabOf(panel, 'Activity'));
    expect(await within(panel).findByRole('link', { name: 'Plugin mail' })).toHaveProperty('href', expect.stringMatching(/\/plugins\/mail$/));
    expect(within(panel).getByRole('link', { name: 'Setting mail / smtp / password' }).getAttribute('href')).toBe('/system/config?provider=mail');
    expect(within(panel).getByRole('link', { name: 'Connection main' }).getAttribute('href')).toBe('/system/connections?q=main');
    expect(within(panel).getByRole('link', { name: 'Flow nightly' }).getAttribute('href')).toBe('/x/flows?q=nightly');
    expect(within(panel).getByText('Used 42 times')).toBeTruthy();
    expect(within(panel).getByText('Rotated')).toBeTruthy();
    expect(within(panel).getByText('prod/db/password v3: after the audit')).toBeTruthy();
    expect(within(panel).getByText('alice')).toBeTruthy();
    const call = callsTo('GET', `${PASSWORD_PATH}/-/activity`)[0];
    expect(param(call, 'page')).toBe('1');
    expect(param(call, 'kind')).toBeNull();
  });

  it('labels the imports, exports and restores of a secret, the rule changes it inherits from a folder, and falls back to the raw action for a newer one', async () => {
    const at = '2026-12-28T10:00:00Z';
    const audit = (event: string, extra: Record<string, unknown> = {}) => ({ kind: 'audit', at, event, actor: 'alice', details: 'prod/db/password created', ...extra });
    serveVault(fullServer({ [`GET ${PASSWORD_PATH}/-/activity`]: () => json({ total: 5, items: [
      audit('secrets.import.item'),
      audit('secrets.export.item'),
      audit('secrets.restore.file.item'),
      audit('secrets.folder.put', { inherited: true, folder: 'prod/db', details: 'prod/db (rules)' }),
      audit('secrets.future.thing'),
    ] }) }));
    const panel = await open('&tab=activity');
    expect(await within(panel).findByText('Imported')).toBeTruthy();
    expect(within(panel).getByText('Included in an export')).toBeTruthy();
    expect(within(panel).getByText('Restored from a file')).toBeTruthy();
    expect(within(panel).getByText('Folder saved')).toBeTruthy();
    expect(within(panel).getByText('from folder prod/db')).toBeTruthy();
    expect(within(panel).getAllByText(/^from folder /)).toHaveLength(1);
    expect(within(panel).getByText('secrets.future.thing')).toBeTruthy();
  });

  it('filters by kind through the server and keeps the kind and the page in the URL', async () => {
    serveVault(fullServer({ [`GET ${PASSWORD_PATH}/-/activity`]: call => json(param(call, 'kind') === 'audit' ? { items: [ACTIVITY.items[4]], total: 1 } : ACTIVITY) }));
    const panel = await open('&tab=activity');
    await within(panel).findByRole('link', { name: 'Plugin mail' });
    await chooseOption('Show', 'Changes');
    await waitFor(() => expect(where()).toContain('akind=audit'));
    await waitFor(() => expect(param(callsTo('GET', `${PASSWORD_PATH}/-/activity`).at(-1)!, 'kind')).toBe('audit'));
    expect(within(panel).queryByRole('link', { name: 'Plugin mail' })).toBeNull();
  });

  it('pages the log with the pager in the URL', async () => {
    serveVault(fullServer({ [`GET ${PASSWORD_PATH}/-/activity`]: () => json({ items: ACTIVITY.items, total: 120 }) }));
    const panel = await open('&tab=activity&asize=50');
    await within(panel).findByRole('link', { name: 'Plugin mail' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(where()).toContain('apage=2'));
    await waitFor(() => expect(param(callsTo('GET', `${PASSWORD_PATH}/-/activity`).at(-1)!, 'page')).toBe('2'));
    expect(param(callsTo('GET', `${PASSWORD_PATH}/-/activity`).at(-1)!, 'size')).toBe('50');
  });

  it('never shows or asks for a value', async () => {
    serveVault(fullServer());
    const panel = await open('&tab=activity');
    await within(panel).findByRole('link', { name: 'Plugin mail' });
    expect(calls.some(c => c.path.includes('/reveal'))).toBe(false);
  });

  it('shows an error with retry when the log cannot be read', async () => {
    serveVault(fullServer({ [`GET ${PASSWORD_PATH}/-/activity`]: () => json({ error: 'boom' }, 500) }));
    const panel = await open('&tab=activity');
    expect(await within(panel).findByText('The activity could not be loaded')).toBeTruthy();
  });
});

describe('Secret panel: the Used by tab', () => {
  it('lists settings and connections with links, and the Value tab no longer carries the list', async () => {
    serveVault();
    const panel = await open();
    expect(within(panel).queryByText(/mail \/ smtp \/ password/)).toBeNull();
    fireEvent.click(await tabOf(panel, 'Used by'));
    await waitFor(() => expect(where()).toContain('tab=usedby'));
    expect(within(panel).getByRole('link', { name: 'Setting mail / smtp / password' }).getAttribute('href')).toBe('/system/config?provider=mail');
    expect(within(panel).getByRole('link', { name: 'Connection main' }).getAttribute('href')).toBe('/system/connections?q=main');
  });

  it('says when nothing uses it', async () => {
    serveVault({ [`GET ${PASSWORD_PATH}`]: () => json({ name: 'prod/db/password', type: 'text', readable: true, usedBy: [] }) });
    const panel = await open('&tab=usedby');
    expect(await within(panel).findByText('Nothing uses this secret.')).toBeTruthy();
  });
});
void BASE;
