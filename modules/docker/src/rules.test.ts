import { describe, expect, it } from 'vitest';
import { bulkRules, containerRules, imageRules, networkRules, starterCompose, stackRules, visibleStackFiles, volumeRules } from './rules';
import type { ContainerState } from './api';
import { container, IMAGES, NETWORKS, PARTIAL_STACK, RUNNING_STACK, STOPPED_STACK, UNEDITABLE_STACK, DOWN_STACK, VOLUMES } from './test/fixtures';

const ALL = { manage: true, admin: true, exec: true, composeAvailable: true };
const NONE = { manage: false, admin: false, composeAvailable: false };

describe('stackRules', () => {
  const cases: Array<[string, typeof RUNNING_STACK, Record<string, boolean>]> = [
    ['running', RUNNING_STACK, { start: false, stop: true, restart: true, pull: true, edit: true, deploy: true, down: true, deleteFile: false }],
    ['partial', PARTIAL_STACK, { start: true, stop: true, restart: true, pull: true, edit: true, deploy: true, down: true, deleteFile: false }],
    ['stopped', STOPPED_STACK, { start: true, stop: false, restart: false, pull: true, edit: true, deploy: true, down: true, deleteFile: false }],
    ['down with a file', DOWN_STACK, { start: false, stop: false, restart: false, pull: false, edit: true, deploy: true, down: false, deleteFile: true }],
    ['not editable', UNEDITABLE_STACK, { start: false, stop: true, restart: true, pull: true, edit: false, deploy: false, down: true, deleteFile: false }],
    ['down without a file', { ...DOWN_STACK, composeFile: null }, { start: false, stop: false, restart: false, pull: false, edit: false, deploy: false, down: false, deleteFile: false }],
  ];
  it.each(cases)('enables the right actions of a %s stack', (_name, stack, expected) => {
    const rules = stackRules(stack, ALL);
    for (const [action, enabled] of Object.entries(expected)) {
      expect(rules[action as keyof typeof rules].enabled, action).toBe(enabled);
      if (!enabled) expect(rules[action as keyof typeof rules].why?.key, `${action} why`).toBeTruthy();
    }
  });

  it('gives the stack reason as the raw text of edit and deploy', () => {
    const rules = stackRules(UNEDITABLE_STACK, ALL);
    expect(rules.edit.why).toEqual({ key: 'docker.why.raw', params: { text: UNEDITABLE_STACK.reason } });
    expect(rules.deploy.why).toEqual(rules.edit.why);
  });

  it('says why start, stop, down and delete file are off', () => {
    expect(stackRules(RUNNING_STACK, ALL).start.why?.key).toBe('docker.why.stackRunning');
    expect(stackRules(STOPPED_STACK, ALL).stop.why?.key).toBe('docker.why.stackNotRunning');
    expect(stackRules(DOWN_STACK, ALL).start.why?.key).toBe('docker.why.noContainers');
    expect(stackRules(DOWN_STACK, ALL).down.why?.key).toBe('docker.why.noContainers');
    expect(stackRules(STOPPED_STACK, ALL).deleteFile.why?.key).toBe('docker.why.stackNotDown');
    expect(stackRules({ ...DOWN_STACK, composeFile: null }, ALL).deleteFile.why?.key).toBe('docker.why.noComposeFile');
  });

  it('shows actions by permission', () => {
    const visible = (caps: Parameters<typeof stackRules>[1]) => Object.entries(stackRules(RUNNING_STACK, caps)).filter(([, r]) => r.visible).map(([k]) => k);
    expect(visible(ALL)).toEqual(['start', 'stop', 'restart', 'pull', 'edit', 'deploy', 'down', 'deleteFile']);
    expect(visible(NONE)).toEqual([]);
    expect(visible({ ...NONE, manage: true })).toEqual(['start', 'stop', 'restart', 'pull']);
    expect(visible({ ...NONE, admin: true, composeAvailable: false })).toEqual(['down']);
    expect(visible({ ...NONE, admin: true, composeAvailable: true })).toEqual(['edit', 'deploy', 'down', 'deleteFile']);
  });
});

describe('containerRules', () => {
  const states: Array<[ContainerState, Record<string, boolean>]> = [
    ['running', { start: false, stop: true, restart: true, pause: true, unpause: false, kill: true, remove: true, edit: true, duplicate: true, logs: true, terminal: true }],
    ['paused', { start: false, stop: true, restart: true, pause: false, unpause: true, kill: true, remove: true, edit: true, duplicate: true, logs: true, terminal: false }],
    ['restarting', { start: false, stop: true, restart: false, pause: false, unpause: false, kill: true, remove: true, edit: true, duplicate: true, logs: true, terminal: false }],
    ['exited', { start: true, stop: false, restart: false, pause: false, unpause: false, kill: false, remove: true, edit: true, duplicate: true, logs: true, terminal: false }],
    ['created', { start: true, stop: false, restart: false, pause: false, unpause: false, kill: false, remove: true, edit: true, duplicate: true, logs: true, terminal: false }],
  ];
  it.each(states)('a %s container', (state, expected) => {
    const rules = containerRules(container('c', { state }), ALL);
    for (const [action, enabled] of Object.entries(expected)) {
      expect(rules[action as keyof typeof rules].enabled, action).toBe(enabled);
      if (!enabled) expect(rules[action as keyof typeof rules].why?.key, `${action} why`).toBeTruthy();
    }
  });

  it('disables every change of a protected container with the protected reason, keeping logs', () => {
    const rules = containerRules(container('keeper', { protected: true }), ALL);
    for (const action of ['start', 'stop', 'restart', 'pause', 'unpause', 'kill', 'remove', 'edit', 'duplicate'] as const) {
      expect(rules[action], action).toEqual({ enabled: false, why: { key: 'docker.why.protected', params: undefined }, visible: true });
    }
    expect(rules.logs.enabled).toBe(true);
    expect(rules.terminal.enabled).toBe(true);
  });

  it('explains a terminal on a stopped container', () => {
    expect(containerRules(container('c', { state: 'exited' }), ALL).terminal.why?.key).toBe('docker.why.notRunning');
  });

  it('shows actions by permission', () => {
    const visible = (caps: Parameters<typeof containerRules>[1]) => Object.entries(containerRules(container('c'), caps)).filter(([, r]) => r.visible).map(([k]) => k);
    expect(visible({ manage: false, admin: false })).toEqual(['logs']);
    expect(visible({ manage: true, admin: false })).toEqual(['start', 'stop', 'restart', 'pause', 'unpause', 'kill', 'logs']);
    expect(visible({ manage: false, admin: true })).toEqual(['remove', 'edit', 'duplicate', 'logs']);
    expect(visible({ manage: false, admin: false, exec: true })).toEqual(['logs', 'terminal']);
  });
});

describe('bulkRules', () => {
  const list = [container('a', { state: 'running' }), container('b', { state: 'exited' }), container('p', { state: 'running', protected: true })];
  const names = (cs: Array<{ name: string }>) => cs.map(c => c.name);

  it('splits the selection into applicable and skipped containers per action', () => {
    const rules = bulkRules(list, ALL);
    expect(names(rules.start.applicable)).toEqual(['b']);
    expect(names(rules.stop.applicable)).toEqual(['a']);
    expect(names(rules.restart.applicable)).toEqual(['a']);
    expect(names(rules.remove.applicable)).toEqual(['a', 'b']);
    expect(rules.stop.skipped.map(s => [s.container.name, s.why.key])).toEqual([['b', 'docker.why.notRunning'], ['p', 'docker.why.protected']]);
    expect(rules.remove.skipped.map(s => s.container.name)).toEqual(['p']);
  });

  it('is disabled when nothing applies, and hidden without permission or selection', () => {
    expect(bulkRules([container('x', { state: 'exited' })], ALL).stop).toMatchObject({ enabled: false, visible: true });
    expect(bulkRules(list, { manage: true, admin: false }).remove.visible).toBe(false);
    expect(bulkRules(list, { manage: false, admin: true }).start.visible).toBe(false);
    expect(bulkRules([], ALL).start.visible).toBe(false);
  });
});

describe('imageRules', () => {
  it('blocks a normal remove while containers use the image, never a forced one', () => {
    const used = imageRules(IMAGES[0]);
    expect(used.remove).toEqual({ enabled: false, why: { key: 'docker.why.imageInUse', params: { count: 1 } } });
    expect(used.forceRemove.enabled).toBe(true);
    expect(imageRules(IMAGES[2]).remove.enabled).toBe(true);
  });

  it('runs and pulls only tagged images', () => {
    expect(imageRules(IMAGES[0]).run.enabled).toBe(true);
    expect(imageRules(IMAGES[0]).pull.enabled).toBe(true);
    const dangling = imageRules(IMAGES[1]);
    expect(dangling.run).toEqual({ enabled: false, why: { key: 'docker.why.noTag', params: undefined } });
    expect(dangling.pull.why?.key).toBe('docker.why.noTag');
    expect(dangling.remove.enabled).toBe(true);
    expect(dangling.forceRemove.enabled).toBe(true);
  });
});

describe('volumeRules', () => {
  it.each([
    ['in use', VOLUMES[0], undefined, false],
    ['unused', VOLUMES[1], undefined, true],
    ['unused but used by a container', VOLUMES[1], 2, false],
  ] as const)('remove of a volume %s', (_name, volume, usedBy, enabled) => {
    const rule = volumeRules(volume, usedBy).remove;
    expect(rule.enabled).toBe(enabled);
    if (!enabled) expect(rule.why?.key).toBe('docker.why.volumeInUse');
  });
});

describe('networkRules', () => {
  const [bridge, shop, spare] = NETWORKS;
  const host = { ...bridge, name: 'host', containers: 0 };

  it('never removes a built-in network', () => {
    expect(networkRules(bridge).remove.why?.key).toBe('docker.why.networkBuiltin');
    expect(networkRules(host).remove.why?.key).toBe('docker.why.networkBuiltin');
  });

  it('keeps a network with containers, removes an empty one', () => {
    expect(networkRules(shop).remove).toEqual({ enabled: false, why: { key: 'docker.why.networkInUse', params: { count: 2 } } });
    expect(networkRules(spare).remove.enabled).toBe(true);
    expect(networkRules(spare, 1).remove.why?.key).toBe('docker.why.networkInUse');
  });

  it('connects and disconnects on bridge and custom networks but not host or none', () => {
    for (const network of [bridge, shop, spare]) {
      expect(networkRules(network).connect.enabled).toBe(true);
      expect(networkRules(network).disconnect.enabled).toBe(true);
    }
    for (const name of ['host', 'none']) {
      const rules = networkRules({ ...host, name });
      expect(rules.connect.why?.key).toBe('docker.why.networkBuiltin');
      expect(rules.disconnect.why?.key).toBe('docker.why.networkBuiltin');
    }
  });
});

describe('visibleStackFiles', () => {
  it('puts the compose file first and hides the plugin private files', () => {
    expect(visibleStackFiles({
      composeFile: '/srv/shop/compose.yaml',
      configFiles: ['/tmp/qodalis-docker-ab12/compose.yaml', '/srv/shop/compose.override.yaml', '/srv/shop/compose.yaml', '/var/folders/xy/T/run/c.yaml', '/data/private/c.yaml'],
    })).toEqual(['/srv/shop/compose.yaml', '/srv/shop/compose.override.yaml']);
  });

  it('keeps ordinary files without a compose file and keeps paths that only look similar', () => {
    expect(visibleStackFiles({ composeFile: null, configFiles: ['/opt/x/a.yaml', '/srv/privately/b.yaml'] })).toEqual(['/opt/x/a.yaml', '/srv/privately/b.yaml']);
    expect(visibleStackFiles({ composeFile: null, configFiles: ['/home/u/.qodalis/docker/c.yaml', '/srv/docker-plugin/c.yaml'] })).toEqual([]);
  });
});

describe('starterCompose', () => {
  it('is a valid starter with one web service', () => {
    const text = starterCompose('blog');
    expect(text).toContain('services:\n  web:\n    image: nginx:alpine');
    expect(text).toContain('"8080:80"');
    expect(text.startsWith('# Stack blog')).toBe(true);
    expect(starterCompose().startsWith('services:')).toBe(true);
  });
});
