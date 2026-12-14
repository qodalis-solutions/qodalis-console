import { describe, expect, it } from 'vitest';
import type { ExtensionApi } from '@qodalis/console-kit';
import * as docker from './api';

/** An ExtensionApi that records the call and answers with an empty object. */
function recorder() {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const call = (method: string) => async (path: string, body?: unknown) => {
    calls.push({ method, path, ...(body === undefined ? {} : { body }) });
    return {};
  };
  const api = { get: call('GET'), post: call('POST'), put: call('PUT'), patch: call('PATCH'), del: call('DELETE') } as unknown as ExtensionApi;
  return { api, calls };
}
const P = '/api/v1/qcli/docker';

describe('REST client: one function per route of the contract', () => {
  it('reads (docker:read)', async () => {
    const { api, calls } = recorder();
    await docker.getHosts(api);
    await docker.getInfo(api);
    await docker.getInfo(api, 'edge');
    await docker.getDiskUsage(api, 'edge');
    await docker.getEvents(api);
    await docker.getEvents(api, 'edge', 86400, { page: 2, size: 50, type: 'container' });
    await docker.getContainers(api);
    await docker.getContainers(api, 'edge', { all: false, stack: 'shop', state: 'running', q: ' web ', page: 3, size: 100 });
    await docker.getContainer(api, 'web');
    await docker.getContainer(api, 'a b/c', 'edge');
    await docker.getLogs(api, 'web');
    await docker.getLogs(api, 'web', 'edge', { tail: 500, since: '2026-12-04T10:00:00.5Z', timestamps: false });
    await docker.getStats(api);
    await docker.getStats(api, 'edge', ['a', 'b']);
    await docker.getImages(api);
    await docker.getStacks(api);
    await docker.getStack(api, 'shop', 'edge');
    await docker.getVolumes(api);
    await docker.getVolume(api, 'pgdata');
    await docker.getNetworks(api);
    await docker.getNetwork(api, 'n1', 'edge');
    await docker.getOperations(api);
    await docker.getOperation(api, 'op1');
    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual([
      `GET ${P}/hosts`,
      `GET ${P}/info`,
      `GET ${P}/info?host=edge`,
      `GET ${P}/df?host=edge`,
      `GET ${P}/events?since=3600&page=1&size=20`,
      `GET ${P}/events?host=edge&since=86400&type=container&page=2&size=50`,
      `GET ${P}/containers?all=true&page=1&size=20`,
      `GET ${P}/containers?host=edge&all=false&stack=shop&state=running&q=web&page=3&size=100`,
      `GET ${P}/containers/web`,
      `GET ${P}/containers/a%20b%2Fc?host=edge`,
      `GET ${P}/containers/web/logs?tail=100&timestamps=true`,
      `GET ${P}/containers/web/logs?host=edge&tail=500&since=2026-12-04T10%3A00%3A00.5Z&timestamps=false`,
      `GET ${P}/stats`,
      `GET ${P}/stats?host=edge&ids=a%2Cb`,
      `GET ${P}/images?page=1&size=20`,
      `GET ${P}/stacks?page=1&size=20`,
      `GET ${P}/stacks/shop?host=edge`,
      `GET ${P}/volumes?page=1&size=20`,
      `GET ${P}/volumes/pgdata`,
      `GET ${P}/networks?page=1&size=20`,
      `GET ${P}/networks/n1?host=edge`,
      `GET ${P}/operations`,
      `GET ${P}/operations/op1`,
    ]);
  });

  it('manages (docker:manage) and executes (docker:exec)', async () => {
    const { api, calls } = recorder();
    for (const action of ['start', 'stop', 'restart', 'kill', 'pause', 'unpause'] as const) await docker.containerAction(api, 'web', action, 'edge');
    await docker.pullImage(api, 'nginx');
    await docker.stackAction(api, 'shop', 'restart');
    await docker.pullStack(api, 'shop', 'edge');
    await docker.execCommand(api, 'web', { command: ['ls', '-la'], user: 'root', workdir: '/', timeoutSeconds: 5 });
    expect(calls).toEqual([
      ...['start', 'stop', 'restart', 'kill', 'pause', 'unpause'].map(a => ({ method: 'POST', path: `${P}/containers/web/${a}?host=edge` })),
      { method: 'POST', path: `${P}/images/pull`, body: { image: 'nginx' } },
      { method: 'POST', path: `${P}/stacks/shop/restart` },
      { method: 'POST', path: `${P}/stacks/shop/pull?host=edge` },
      { method: 'POST', path: `${P}/exec/web`, body: { command: ['ls', '-la'], user: 'root', workdir: '/', timeoutSeconds: 5 } },
    ]);
  });

  it('administers (docker:admin)', async () => {
    const { api, calls } = recorder();
    await docker.removeContainer(api, 'web', 'edge', { force: true, volumes: true });
    await docker.removeContainer(api, 'web');
    await docker.pruneContainers(api);
    await docker.removeImage(api, 'sha256:abc', undefined, true);
    await docker.pruneImages(api);
    await docker.pruneImages(api, 'edge', true);
    await docker.createVolume(api, { name: 'v', driver: 'local', labels: { a: 'b' } });
    await docker.removeVolume(api, 'v', undefined, true);
    await docker.pruneVolumes(api);
    await docker.createNetwork(api, { name: 'n', internal: true, subnet: '10.0.0.0/24' }, 'edge');
    await docker.removeNetwork(api, 'n');
    await docker.pruneNetworks(api);
    await docker.stackDown(api, 'shop');
    expect(calls).toEqual([
      { method: 'DELETE', path: `${P}/admin/containers/web?host=edge&force=true&volumes=true` },
      { method: 'DELETE', path: `${P}/admin/containers/web` },
      { method: 'POST', path: `${P}/admin/containers/prune` },
      { method: 'DELETE', path: `${P}/admin/images/sha256%3Aabc?force=true` },
      { method: 'POST', path: `${P}/admin/images/prune`, body: {} },
      { method: 'POST', path: `${P}/admin/images/prune?host=edge`, body: { all: true } },
      { method: 'POST', path: `${P}/admin/volumes`, body: { name: 'v', driver: 'local', labels: { a: 'b' } } },
      { method: 'DELETE', path: `${P}/admin/volumes/v?force=true` },
      { method: 'POST', path: `${P}/admin/volumes/prune` },
      { method: 'POST', path: `${P}/admin/networks?host=edge`, body: { name: 'n', internal: true, subnet: '10.0.0.0/24' } },
      { method: 'DELETE', path: `${P}/admin/networks/n` },
      { method: 'POST', path: `${P}/admin/networks/prune` },
      { method: 'POST', path: `${P}/admin/stacks/shop/down` },
    ]);
  });

  it('compose (section 12): the compose probe, the file, up, down with volumes and the file removal', async () => {
    const { api, calls } = recorder();
    await docker.getCompose(api);
    await docker.getCompose(api, 'edge');
    await docker.putStackCompose(api, 'blog', 'services: {}', 'edge');
    await docker.stackUp(api, 'blog', { pull: true });
    await docker.stackUp(api, 'blog', { pull: false }, 'edge');
    await docker.stackDown(api, 'blog', 'edge', { volumes: true });
    await docker.stackDown(api, 'blog', undefined, { volumes: false });
    await docker.deleteStackCompose(api, 'blog', 'edge');
    expect(calls).toEqual([
      { method: 'GET', path: `${P}/compose` },
      { method: 'GET', path: `${P}/compose?host=edge` },
      { method: 'PUT', path: `${P}/admin/stacks/blog/compose?host=edge`, body: { content: 'services: {}' } },
      { method: 'POST', path: `${P}/admin/stacks/blog/up`, body: { pull: true } },
      { method: 'POST', path: `${P}/admin/stacks/blog/up?host=edge`, body: { pull: false } },
      { method: 'POST', path: `${P}/admin/stacks/blog/down?host=edge`, body: { volumes: true } },
      { method: 'POST', path: `${P}/admin/stacks/blog/down`, body: { volumes: false } },
      { method: 'DELETE', path: `${P}/admin/stacks/blog/compose?host=edge` },
    ]);
  });

  it('a server that does not page yet: the old answer is filtered and cut to the page in the browser', async () => {
    const rows = Array.from({ length: 45 }, (_, i) => ({ id: `id${i}`, name: `web${i}`, image: 'nginx', state: i % 2 ? 'running' : 'exited', stack: null, status: '' }));
    const old = { get: async () => ({ host: 'local', containers: rows }) } as unknown as ExtensionApi;
    const first = await docker.getContainers(old, undefined, { page: 1, size: 20 });
    expect(first.total).toBe(45);
    expect(first.items).toHaveLength(20);
    expect((await docker.getContainers(old, undefined, { page: 3, size: 20 })).items).toHaveLength(5);
    const running = await docker.getContainers(old, undefined, { state: 'running', q: 'web1' });
    expect(running.items.every(c => c.state === 'running' && c.name.includes('web1'))).toBe(true);
    expect(running.total).toBe(rows.filter(c => c.state === 'running' && c.name.includes('web1')).length);
    const events = { get: async () => ({ host: 'local', events: [{ type: 'image' }, { type: 'container' }] }) } as unknown as ExtensionApi;
    expect((await docker.getEvents(events, undefined, 3600, { type: 'container' })).total).toBe(1);
  });

  it('a paged answer is used as it is, and the pickers read every page of 100', async () => {
    const seen: string[] = [];
    const api = {
      get: async (path: string) => {
        seen.push(path);
        const page = Number(new URL(path, 'http://x').searchParams.get('page'));
        return { host: 'local', items: Array.from({ length: page === 1 ? 100 : 20 }, (_, i) => ({ name: `v${page}-${i}` })), total: 120 };
      },
    } as unknown as ExtensionApi;
    expect(await docker.getAllVolumes(api, 'edge')).toHaveLength(120);
    expect(seen).toEqual([`${P}/volumes?host=edge&page=1&size=100`, `${P}/volumes?host=edge&page=2&size=100`]);
  });
});
