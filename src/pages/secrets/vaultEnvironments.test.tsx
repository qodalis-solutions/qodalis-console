// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, selectedText } from '@qodalis/console-kit/testing';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { BASE, ENVIRONMENTS, ITEMS, OVERVIEW, PASSWORD_PATH, callsTo, calls, fullServer, item, listCalls, mountVault, param, serveVault, where } from './vaultTestSupport';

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

const withEnvs = [{ ...ITEMS[0], environments: ['dev', 'prod'] }, ...ITEMS.slice(1).map(i => ({ ...i, environments: [] as string[] }))];
const OWN = [{ ...ITEMS[0], environment: 'prod' }];
/** `resolved=true` with an environment: every secret, an own value marked `environment`, the base's marked `fallback`. */
const RESOLVED = [{ ...ITEMS[0], environment: 'prod' }, ...ITEMS.slice(1).map(i => ({ ...i, fallback: true }))];
const envServer = (extra: Record<string, (c: import('./vaultTestSupport').Call) => Response> = {}) =>
  serveVault(fullServer({
    [`GET ${BASE}`]: c => json(param(c, 'env') ? (param(c, 'resolved') === 'true' ? { items: RESOLVED, total: 5 } : { items: OWN, total: 1 }) : { items: withEnvs, total: 5 }),
    ...extra,
  }));

const optionsOf = (name: string) => {
  const trigger = screen.getByRole('combobox', { name });
  fireEvent.click(trigger);
  const list = document.getElementById(trigger.getAttribute('aria-controls') ?? '')!;
  return within(list).getAllByRole('option').map(o => o.querySelector('[data-option-label]')?.textContent ?? o.textContent);
};

describe('Environments: the switcher', () => {
  it('shows one when the server knows more than one: base values first, the current one marked; asks once', async () => {
    envServer();
    await mountVault();
    expect(selectedText('Environment')).toEqual(['Base values']);
    expect(callsTo('GET', `${BASE}/environments`)).toHaveLength(1);
    expect(optionsOf('Environment')).toEqual(['Base values', 'dev', 'staging', 'prod (current)']);
  });

  it('falls back to the overview (environment, environments) on a server without the route', async () => {
    serveVault({ [`GET ${BASE}/overview`]: () => json({ ...OVERVIEW, environment: 'staging', environments: ['dev', 'staging'] }) });
    await mountVault();
    expect(optionsOf('Environment')).toEqual(['Base values', 'dev', 'staging (current)']);
  });

  it.each([
    ['a server without the route and an overview without environments', undefined],
    ['a server with one environment', { current: 'prod', known: ['prod'] }],
    ['a server with none', { known: [] }],
  ])('is absent for %s', async (_name, answer) => {
    serveVault(answer ? fullServer({ [`GET ${BASE}/environments`]: () => json(answer) }) : {});
    await mountVault();
    expect(screen.queryByRole('combobox', { name: 'Environment' })).toBeNull();
    expect(screen.queryByText(/fallback/i)).toBeNull();
    expect(listCalls().every(c => param(c, 'env') === null)).toBe(true);
  });

  it('chooses an environment: it goes into the URL and every list request, and the page starts at page one', async () => {
    envServer();
    await mountVault('/secrets?page=2');
    await chooseOption('Environment', 'staging');
    await waitFor(() => expect(where()).toContain('env=staging'));
    expect(where()).not.toContain('page=2');
    await waitFor(() => expect(param(listCalls().at(-1)!, 'env')).toBe('staging'));
    await chooseOption('Environment', 'Base values');
    await waitFor(() => expect(where()).not.toContain('env='));
  });

  it('shows in the base list which environments have a value of their own', async () => {
    envServer();
    await mountVault();
    const rows = (await screen.findAllByRole('row')).slice(1);
    const text = (leaf: string) => rows.find(r => within(r).queryByRole('button', { name: leaf }))!.textContent;
    expect(text('password')).toContain('dev, prod');
    expect(text('api-key')).toContain('Base value only');
    expect(screen.queryByRole('checkbox', { name: 'Only own values' })).toBeNull();
  });

  it('shows the resolved list for an environment by default: each row tagged "Own value" or "From base"', async () => {
    envServer();
    await mountVault('/secrets?env=prod');
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(rows).toHaveLength(5);
    expect(param(listCalls().at(-1)!, 'resolved')).toBe('true');
    expect(param(listCalls().at(-1)!, 'env')).toBe('prod');
    expect(rows[0].textContent).toContain('Own value');
    expect(rows[1].textContent).toContain('From base');
    expect(screen.queryByText(/Only the secrets with a value of their own/)).toBeNull();
  });

  it('"Only own values" is a filter kept in the URL: the list of the environment without `resolved`, with a note', async () => {
    envServer();
    await mountVault('/secrets?env=prod');
    await screen.findAllByRole('row');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only own values' }));
    await waitFor(() => expect(where()).toContain('own=1'));
    await waitFor(() => expect(param(listCalls().at(-1)!, 'resolved')).toBeNull());
    expect(param(listCalls().at(-1)!, 'env')).toBe('prod');
    expect(await screen.findByText('Only the secrets with a value of their own in prod are listed; the others use the base value.')).toBeTruthy();
    const own = (await screen.findAllByRole('row')).slice(1);
    expect(own).toHaveLength(1);
    expect(own[0].textContent).toContain('Own value');
  });

  it('keeps the old tag on a server without `resolved` (an item with neither marker)', async () => {
    serveVault(fullServer({ [`GET ${BASE}`]: c => json(param(c, 'env') ? { items: [ITEMS[0]], total: 1 } : { items: withEnvs, total: 5 }) }));
    await mountVault('/secrets?env=prod');
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('From prod');
  });

  it('offers the switcher when the server has no environment of its own (current: null)', async () => {
    serveVault(fullServer({ [`GET ${BASE}/environments`]: () => json({ current: null, known: ['dev', 'prod'] }) }));
    await mountVault();
    expect(optionsOf('Environment')).toEqual(['Base values', 'dev', 'prod']);
  });
});

describe('Environments: the panel and the wizard', () => {
  it('asks the secret of the chosen environment and reveals its own value there', async () => {
    envServer({
      [`GET ${PASSWORD_PATH}`]: c => json(param(c, 'env') ? { ...item(), environment: 'prod', usedBy: [] } : { ...item(), environments: ['prod'], usedBy: [] }),
      [`POST ${PASSWORD_PATH}/-/reveal`]: () => json({ value: 'x-secret' }),
    });
    await mountVault(`/secrets?env=prod&secret=${encodeURIComponent('prod/db/password')}`);
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    expect(await within(panel).findByText('From prod')).toBeTruthy();
    expect(param(callsTo('GET', PASSWORD_PATH)[0], 'env')).toBe('prod');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Reveal password' }));
    await waitFor(() => expect(callsTo('POST', `${PASSWORD_PATH}/-/reveal`)).toHaveLength(1));
    expect(param(callsTo('POST', `${PASSWORD_PATH}/-/reveal`)[0], 'env')).toBe('prod');
  });

  it('shows the base value when the environment has none (`resolved` answers it marked `fallback`, in one request), and works on the base then', async () => {
    envServer({
      [`GET ${PASSWORD_PATH}`]: c => json(param(c, 'resolved') === 'true' ? { ...item(), fallback: true, usedBy: [] } : { error: 'no secret', code: 'not_found' }, param(c, 'resolved') === 'true' ? 200 : 404),
      [`POST ${PASSWORD_PATH}/-/reveal`]: () => json({ value: 'x-secret' }),
    });
    await mountVault(`/secrets?env=staging&secret=${encodeURIComponent('prod/db/password')}`);
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    expect(await within(panel).findByText('Base (fallback)')).toBeTruthy();
    expect(within(panel).getByText('Value from')).toBeTruthy();
    expect(callsTo('GET', PASSWORD_PATH).map(c => [param(c, 'env'), param(c, 'resolved')])).toEqual([['staging', 'true']]);
    fireEvent.click(await within(panel).findByRole('button', { name: 'Reveal password' }));
    await waitFor(() => expect(callsTo('POST', `${PASSWORD_PATH}/-/reveal`)).toHaveLength(1));
    expect(param(callsTo('POST', `${PASSWORD_PATH}/-/reveal`)[0], 'env')).toBeNull();
  });

  it('lists in the base panel the environments that have their own value', async () => {
    envServer({ [`GET ${PASSWORD_PATH}`]: () => json({ ...item(), environments: ['dev', 'prod'], usedBy: [] }) });
    await mountVault(`/secrets?secret=${encodeURIComponent('prod/db/password')}`);
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    expect(await within(panel).findByText('Own values in')).toBeTruthy();
    expect(within(panel).getByText('dev, prod')).toBeTruthy();
  });

  const create = async () => {
    envServer({ [`PUT ${BASE}/prod/new`]: () => json(item({ name: 'prod/new' }), 201) });
    await mountVault('/secrets?env=staging');
    fireEvent.click(screen.getByRole('button', { name: 'New secret' }));
    await screen.findByRole('dialog', { name: 'New secret' });
    fireEvent.click(screen.getByRole('button', { name: /^Text/ }));
    fireEvent.change(screen.getByLabelText(/^Value/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'new' } });
    fireEvent.change(screen.getByLabelText(/^Folder$/), { target: { value: 'prod' } });
  };

  it('creates a new secret as a base value even in an environment view (the server needs the base first), without the override choice', async () => {
    await create();
    expect(screen.queryByRole('checkbox', { name: /Override for this environment/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(param(calls.find(c => c.method === 'PUT')!, 'env')).toBeNull();
  });

  it('edits a base value seen from an environment: "override" writes the value for that environment only', async () => {
    envServer({
      [`GET ${PASSWORD_PATH}`]: c => json({ ...item(), ...(param(c, 'env') ? { fallback: true } : { environments: [] }), usedBy: [] }),
      [`PUT ${PASSWORD_PATH}`]: () => json(item()),
    });
    await mountVault(`/secrets?env=staging&secret=${encodeURIComponent('prod/db/password')}`);
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit prod/db/password' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'Override for this environment (staging)' }));
    fireEvent.change(within(dialog).getByLabelText(/^Description/), { target: { value: 'for staging' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(param(calls.find(c => c.method === 'PUT')!, 'env')).toBe('staging');
  });

  it('explains a 409 no_base in words', async () => {
    envServer({ [`PUT ${BASE}/prod/new`]: () => json({ error: 'there is no secret prod/new: create it before giving it a value for staging', code: 'no_base' }, 409) });
    await mountVault('/secrets?env=staging');
    fireEvent.click(screen.getByRole('button', { name: 'New secret' }));
    await screen.findByRole('dialog', { name: 'New secret' });
    fireEvent.click(screen.getByRole('button', { name: /^Text/ }));
    fireEvent.change(screen.getByLabelText(/^Value/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'new' } });
    fireEvent.change(screen.getByLabelText(/^Folder$/), { target: { value: 'prod' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Create the secret first: a value for an environment needs a base value.')).toBeTruthy();
  });

  it('does not offer the override on a server without environments', async () => {
    serveVault();
    await mountVault();
    fireEvent.click(screen.getByRole('button', { name: 'New secret' }));
    await screen.findByRole('dialog', { name: 'New secret' });
    fireEvent.click(screen.getByRole('button', { name: /^Text/ }));
    fireEvent.change(screen.getByLabelText(/^Value/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.queryByRole('checkbox', { name: /Override for this environment/ })).toBeNull();
  });
});
void ENVIRONMENTS;
