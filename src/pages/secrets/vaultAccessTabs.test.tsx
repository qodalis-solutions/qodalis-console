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

describe('Secret panel: the Access tab', () => {
  it('lists the rules that apply, each with where it comes from, and links an inherited one to its folder', async () => {
    serveVault(fullServer());
    const panel = await open();
    fireEvent.click(await tabOf(panel, 'Access'));
    await waitFor(() => expect(where()).toContain('tab=access'));
    const rules = await within(panel).findAllByRole('listitem');
    expect(within(rules[0]).getByText('Group')).toBeTruthy();
    expect(within(rules[0]).getByText('ops')).toBeTruthy();
    expect(within(rules[0]).getByText('Use')).toBeTruthy();
    expect(within(rules[0]).getByText('Read')).toBeTruthy();
    expect(within(rules[0]).getByText('Inherited from folder prod')).toBeTruthy();
    expect(within(rules[1]).getByText('alice')).toBeTruthy();
    expect(within(rules[1]).getByText('Set on this secret')).toBeTruthy();
    expect(within(rules[1]).queryByRole('button', { name: /^Rules of/ })).toBeNull();
    fireEvent.click(within(rules[0]).getByRole('button', { name: 'Rules of prod' }));
    expect(await screen.findByRole('dialog', { name: 'Access rules: prod' })).toBeTruthy();
  });

  it('is read-only: no control changes a rule here', async () => {
    serveVault(fullServer());
    const panel = await open('&tab=access');
    await within(panel).findByText('Inherited from folder prod');
    expect(within(panel).queryByRole('button', { name: /remove|add rule|save/i })).toBeNull();
  });

  it('says so when nothing restricts the secret', async () => {
    serveVault(fullServer({ [`GET ${PASSWORD_PATH}/-/access`]: () => json({ rules: [] }) }));
    const panel = await open('&tab=access');
    expect(await within(panel).findByText('No rule applies: the global permissions decide.')).toBeTruthy();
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
    expect(within(panel).getByText('alice')).toBeTruthy();
    const call = callsTo('GET', `${PASSWORD_PATH}/-/activity`)[0];
    expect(param(call, 'page')).toBe('1');
    expect(param(call, 'kind')).toBeNull();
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
