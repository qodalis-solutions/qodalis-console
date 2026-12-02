// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dependencyRows, getPluginDependencyGraph, hasDeclarations, readDeclarations, readDependencyFields, splitRange, unmetDependencies,
} from './pluginDependencies';
import {
  getInstalledServerPlugins, getServerPlugin, getServerPluginPlan, installServerPlugin, removeServerPlugin, serverErrorPlan,
  serverPluginErrorKind, updateServerPlugin,
} from './serverMarketplace';
import { getInstalledPlugins } from './plugins';
import { ApiError } from './client';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let answer: (url: string, init?: RequestInit) => Response;
const calls: Array<{ url: string; method: string; body?: string }> = [];

beforeEach(() => {
  calls.length = 0;
  answer = () => json({ error: 'not found' }, 404);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? 'GET', body: init?.body as string | undefined });
    return answer(String(input), init);
  }));
});

afterEach(() => vi.unstubAllGlobals());

describe('declarations', () => {
  it('reads the four fields, normalizing the object form of requires to before:<range>', () => {
    expect(readDeclarations({
      requires: { users: { range: '*', order: 'before' }, contacts: '>=1.2', bad: 3 },
      optional: { search: '*' },
      requiresCapability: ['messaging.email', 7],
      provides: ['store'],
    })).toEqual({
      requires: { users: 'before:*', contacts: '>=1.2' },
      optional: { search: '*' },
      requiresCapability: ['messaging.email'],
      provides: ['store'],
    });
  });

  it('leaves absent fields out, so older servers declare nothing', () => {
    expect(readDeclarations({ name: 'x' })).toEqual({});
    expect(hasDeclarations({})).toBe(false);
    expect(hasDeclarations({ requires: {} })).toBe(true);
  });

  it('splits the before form and treats an empty range as any version', () => {
    expect(splitRange('before:^1.2')).toEqual({ range: '^1.2', order: 'before' });
    expect(splitRange('>=1.0')).toEqual({ range: '>=1.0' });
    expect(splitRange('')).toEqual({ range: '*' });
  });

  it('lists the server states, else rows from the declarations without a status', () => {
    const dependencies = [{ kind: 'requires' as const, id: 'users', status: 'ok' as const }];
    expect(dependencyRows({ requires: { x: '*' }, dependencies })).toBe(dependencies);
    expect(dependencyRows({ requires: { users: 'before:*' }, optional: { search: '^2' }, requiresCapability: ['mail'] })).toEqual([
      { kind: 'requires', id: 'users', range: '*', order: 'before' },
      { kind: 'optional', id: 'search', range: '^2' },
      { kind: 'capability', id: 'mail' },
    ]);
  });

  it('reads dependency states, dropping malformed ones; unmet are the hard ones not ok', () => {
    const fields = readDependencyFields({
      dependencies: [
        { kind: 'requires', id: 'contacts', status: 'missing' },
        { kind: 'optional', id: 'search', status: 'missing' },
        { kind: 'capability', id: 'mail', status: 'ok', providedBy: ['smtp'] },
        { kind: 'requires', status: 'ok' },
        'junk',
      ],
      dependents: ['site', 4],
    });
    expect(fields.dependencies).toHaveLength(3);
    expect(fields.dependents).toEqual(['site']);
    expect(unmetDependencies(fields.dependencies).map(d => d.id)).toEqual(['contacts']);
  });
});

describe('getPluginDependencyGraph', () => {
  it('is null on servers without it (404, 405, "Plugin not found")', async () => {
    expect(await getPluginDependencyGraph()).toBeNull();
    answer = () => json({ error: 'Method not allowed' }, 405);
    expect(await getPluginDependencyGraph()).toBeNull();
  });

  it('reads nodes and edges and adds a missing node for an edge to an unlisted plugin', async () => {
    answer = () => json({
      nodes: [{ id: 'store', package: '@acme/store', version: '1.2.0', status: 'needs-dependencies', source: 'marketplace', provides: ['store'] }],
      edges: [{ from: 'store', to: 'contacts', kind: 'requires', range: '>=1.2', status: 'missing' }, { from: 'store' }],
    });
    const graph = await getPluginDependencyGraph();
    expect(graph?.nodes.map(n => [n.id, n.status])).toEqual([['store', 'needs-dependencies'], ['contacts', 'missing']]);
    expect(graph?.edges).toEqual([{ from: 'store', to: 'contacts', kind: 'requires', range: '>=1.2', status: 'missing' }]);
  });

  it('throws other failures', async () => {
    answer = () => json({ error: 'boom' }, 500);
    await expect(getPluginDependencyGraph()).rejects.toBeInstanceOf(ApiError);
  });
});

describe('getServerPluginPlan', () => {
  it('asks with the action, name and version, and is null on servers without plans', async () => {
    expect(await getServerPluginPlan('install', 'store', '1.2.0')).toBeNull();
    expect(calls[0].url).toBe('/api/v1/qcli/server/marketplace/plan?action=install&name=store&version=1.2.0');
  });

  it('reads every list (empty when left out) and is not ok with conflicts', async () => {
    answer = () => json({
      action: 'install', ok: true, plugin: { name: 'store', version: '1.2.0' },
      install: [{ name: 'contacts', package: '@acme/contacts', version: '1.3.0', range: '>=1.2', requiredBy: ['store'] }, { version: '1' }],
      conflicts: [{ id: 'media', kind: 'requires', reason: 'incompatible', range: '>=2', found: '1.0.0', message: 'media 1.0.0 is installed' }],
    });
    const plan = await getServerPluginPlan('install', 'store');
    expect(plan).toMatchObject({
      action: 'install', ok: false, plugin: { name: 'store', version: '1.2.0' },
      install: [{ name: 'contacts', version: '1.3.0', requiredBy: ['store'] }],
      update: [], satisfied: [], optional: [], capabilities: [], dependents: [],
      conflicts: [{ id: 'media', reason: 'incompatible', found: '1.0.0' }],
    });
  });
});

describe('server plugin writes', () => {
  beforeEach(() => {
    answer = () => json({ name: 'store', version: '1.2.0', status: 'pending', restartRequired: true, installed: [{ name: 'contacts', version: '1.3.0' }, { name: 'store', version: '1.2.0' }] }, 202);
  });

  it('installs with dependencies when asked, and as before otherwise', async () => {
    const result = await installServerPlugin('store', undefined, { dependencies: true });
    expect(JSON.parse(calls[0].body!)).toEqual({ name: 'store', dependencies: true });
    expect(result.installedPlugins).toEqual([{ name: 'contacts', version: '1.3.0' }, { name: 'store', version: '1.2.0' }]);
    await installServerPlugin('store', undefined, { dependencies: false });
    expect(JSON.parse(calls[1].body!)).toEqual({ name: 'store', dependencies: false });
    await installServerPlugin('store');
    expect(JSON.parse(calls[2].body!)).toEqual({ name: 'store' });
  });

  it('forces an update in the body and a remove in the query', async () => {
    await updateServerPlugin('store', undefined, { force: true });
    expect(calls[0]).toMatchObject({ method: 'PUT', body: JSON.stringify({ force: true }) });
    await removeServerPlugin('store', { force: true });
    expect(calls[1]).toMatchObject({ method: 'DELETE', url: '/api/v1/qcli/server/marketplace/installed/store?force=true' });
    await removeServerPlugin('store');
    expect(calls[2].url).toBe('/api/v1/qcli/server/marketplace/installed/store');
  });
});

describe('dependency errors', () => {
  const conflict = (code: string, extra: object = {}) => new ApiError('{}', 409, 'Conflict', JSON.stringify({ error: 'nope', code, ...extra }));

  it('reads the 409 codes; a 409 without one is still the host clash', () => {
    expect(serverPluginErrorKind(conflict('dependency-conflict'))).toBe('dependency-conflict');
    expect(serverPluginErrorKind(conflict('has-dependents'))).toBe('has-dependents');
    expect(serverPluginErrorKind(conflict('breaks-dependents'))).toBe('breaks-dependents');
    expect(serverPluginErrorKind(new ApiError('installed in code', 409))).toBe('clash');
  });

  it('reads the plan or the dependents a 409 carries', () => {
    const plan = serverErrorPlan(conflict('dependency-conflict', { plan: { ok: false, conflicts: [{ id: 'x', reason: 'missing' }] } }), 'install', 'store');
    expect(plan?.conflicts).toEqual([{ id: 'x', reason: 'missing' }]);
    const dependents = serverErrorPlan(conflict('has-dependents', { dependents: ['site', { name: 'shop', range: '>=1' }] }), 'remove', 'store');
    expect(dependents?.dependents).toEqual([{ name: 'site' }, { name: 'shop', range: '>=1' }]);
    expect(dependents?.ok).toBe(false);
  });
});

describe('the new fields on existing lists', () => {
  it('reads needs-dependencies and the dependency fields of installed server plugins', async () => {
    answer = () => json([{
      name: 'store', package: '@acme/store', version: '1.2.0', status: 'needs-dependencies', loadedVersion: null,
      requires: { contacts: '>=1.2' }, dependencies: [{ kind: 'requires', id: 'contacts', status: 'missing' }], dependents: [], auto: true,
    }]);
    const [store] = await getInstalledServerPlugins();
    expect(store).toMatchObject({ status: 'needs-dependencies', requires: { contacts: '>=1.2' }, dependents: [], auto: true });
    expect(store.dependencies?.[0]).toEqual({ kind: 'requires', id: 'contacts', status: 'missing' });
  });

  it('reads the declarations of each marketplace version', async () => {
    answer = () => json({ name: 'store', versions: [{ version: '1.2.0', platform: 'node', requires: { contacts: '>=1.2' }, provides: ['store'] }] });
    const details = await getServerPlugin('store');
    expect(details.versions[0]).toMatchObject({ requires: { contacts: '>=1.2' }, provides: ['store'] });
  });

  it('normalizes the dependency fields of /plugins/installed and keeps the rest as sent', async () => {
    answer = () => json([{
      id: '@acme/store', name: 'Store', status: 'needs-dependencies', pluginId: 'store',
      requires: { users: { range: '*', order: 'before' } }, dependencies: [{ id: 'users', status: 'weird' }], dependents: ['site'],
    }, { name: 'no id' }]);
    expect(await getInstalledPlugins()).toEqual([{
      id: '@acme/store', name: 'Store', status: 'needs-dependencies', pluginId: 'store',
      requires: { users: 'before:*' }, dependencies: [{ kind: 'requires', id: 'users', status: 'invalid' }], dependents: ['site'],
    }]);
  });
});

describe('Node server final shapes', () => {
  it('reads requiredBy on plan conflicts', async () => {
    answer = () => json({ ok: false, conflicts: [{ id: 'geo', kind: 'requires', reason: 'blocked', requiredBy: ['weather', 3], message: 'unverified publisher' }] });
    const plan = await getServerPluginPlan('install', 'weather');
    expect(plan?.conflicts).toEqual([{ id: 'geo', kind: 'requires', reason: 'blocked', requiredBy: ['weather'], message: 'unverified publisher' }]);
  });

  it('reads dependency-failed with any status, and what failed and was installed', async () => {
    const { serverErrorDependencyFailure } = await import('./serverMarketplace');
    const err = new ApiError('{}', 502, 'Bad Gateway', JSON.stringify({
      error: 'registry unreachable', code: 'dependency-failed', failed: { name: 'geo', version: '2.0.0' }, installed: [{ name: 'maps', version: '1.1.0' }, 'users'],
    }));
    expect(serverPluginErrorKind(err)).toBe('dependency-failed');
    expect(serverErrorDependencyFailure(err)).toEqual({ failed: 'geo', installed: ['maps 1.1.0', 'users'], error: 'registry unreachable' });
    expect(serverErrorDependencyFailure(new ApiError('x', 500))).toBeNull();
  });

  it('reads version and message on graph edges and missing nodes with empty provides', async () => {
    answer = () => json({
      nodes: [{ id: 'store', status: 'loaded' }, { id: 'contacts', status: 'missing', provides: [] }],
      edges: [{ from: 'store', to: 'contacts', kind: 'requires', range: '>=1.2', status: 'incompatible', version: '1.1.0', message: 'needs >=1.2, found 1.1.0' }],
    });
    const graph = await getPluginDependencyGraph();
    expect(graph?.nodes[1]).toEqual({ id: 'contacts', status: 'missing', provides: [] });
    expect(graph?.edges[0]).toMatchObject({ version: '1.1.0', message: 'needs >=1.2, found 1.1.0' });
  });
});
