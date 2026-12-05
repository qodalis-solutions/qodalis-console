import type { Container, Image, Network, Stack, Volume } from './api';
import { containerActions } from './format';

/**
 * State rules of the Docker module: pure functions that say whether an action makes sense for a resource and, when it
 * does not, why. `why` is an i18n key plus parameters (`docker.why.*`), so the caller translates it and shows it as the
 * tooltip (`title`) of the disabled control.
 *
 * Visibility is separate from enablement: an `ActionRule` also has `visible` (the caller's permission). The callers
 * already pass `manage`/`admin` as false in read-only mode, so nothing is visible then; the rules do not know about
 * read-only mode themselves.
 */
export type Why = { key: string; params?: Record<string, string | number> };
export type Rule = { enabled: boolean; why?: Why };
/** A rule plus whether the caller may see the action at all (permission, compose available). */
export type ActionRule = Rule & { visible: boolean };

export interface Caps {
  /** `docker:manage` (and not read-only). */
  manage: boolean;
  /** `docker:admin` (and not read-only). */
  admin: boolean;
  /** `docker:exec` (and not read-only); containers' terminal. Default false. */
  exec?: boolean;
}

export interface StackCaps extends Caps {
  composeAvailable: boolean;
}

const ok: Rule = { enabled: true };
const no = (key: string, params?: Record<string, string | number>): Rule => ({ enabled: false, why: { key, params } });
const when = (enabled: boolean, key: string, params?: Record<string, string | number>): Rule => (enabled ? ok : no(key, params));
const seen = (rule: Rule, visible: boolean): ActionRule => ({ ...rule, visible });

// --- stacks

export interface StackRules {
  start: ActionRule;
  stop: ActionRule;
  restart: ActionRule;
  pull: ActionRule;
  edit: ActionRule;
  deploy: ActionRule;
  down: ActionRule;
  deleteFile: ActionRule;
}

export function stackRules(stack: Stack, caps: StackCaps): StackRules {
  const none = stack.containers === 0;
  const someStopped = stack.running < stack.containers;
  const someRunning = stack.running > 0;
  const manage = caps.manage;
  const files = caps.admin && caps.composeAvailable;

  const start = none
    ? no('docker.why.noContainers')
    : when(someStopped, 'docker.why.stackRunning', { count: stack.containers });
  const stopLike = when(someRunning, 'docker.why.stackNotRunning');
  const withContainers = when(!none, 'docker.why.noContainers');

  let edit: Rule;
  if (stack.editable === false) {
    edit = no('docker.why.raw', { text: stack.reason ?? '' });
    if (!stack.reason) edit = no('docker.why.stackNotEditable');
  } else if (stack.composeFile === null) {
    edit = no('docker.why.noComposeFile');
  } else {
    edit = ok;
  }

  const deleteFile = stack.composeFile === null
    ? no('docker.why.noComposeFile')
    : when(stack.state === 'down', 'docker.why.stackNotDown');

  return {
    start: seen(start, manage),
    stop: seen(stopLike, manage),
    restart: seen(stopLike, manage),
    pull: seen(withContainers, manage),
    edit: seen(edit, files),
    deploy: seen(edit, files),
    down: seen(withContainers, caps.admin),
    deleteFile: seen(deleteFile, files),
  };
}

/**
 * The config files of a stack worth showing. The plugin's private files (a temporary compose run, its data folder) are
 * recognised by the path, heuristically: a segment `tmp`, `private`, `qodalis-docker*`, `docker-plugin*`/`dockerplugin*`
 * or `.qodalis*`, or a path under `/var/folders/` (macOS temporary folders). The stack's `composeFile` (the managed
 * file) comes first and is always kept; the rest keep their order, without duplicates.
 */
const PRIVATE_FILE = /(^|\/)(tmp|private|qodalis-docker[^/]*|docker-?plugin[^/]*|\.qodalis[^/]*)(\/|$)|^\/var\/folders\//i;

export function visibleStackFiles(stack: Pick<Stack, 'configFiles' | 'composeFile'>): string[] {
  const out: string[] = [];
  if (stack.composeFile) out.push(stack.composeFile);
  for (const file of stack.configFiles ?? []) {
    if (!PRIVATE_FILE.test(file) && !out.includes(file)) out.push(file);
  }
  return out;
}

/** The editable starter file of "New stack": one `web` service. */
export function starterCompose(name = ''): string {
  return `${name ? `# Stack ${name}\n` : ''}services:\n  web:\n    image: nginx:alpine\n    ports:\n      - "8080:80"\n    restart: unless-stopped\n`;
}

// --- containers

export interface ContainerRules {
  start: ActionRule;
  stop: ActionRule;
  restart: ActionRule;
  pause: ActionRule;
  unpause: ActionRule;
  kill: ActionRule;
  remove: ActionRule;
  edit: ActionRule;
  duplicate: ActionRule;
  logs: ActionRule;
  terminal: ActionRule;
}

const PROTECTED = 'docker.why.protected';

/**
 * Change actions of a protected container (everything but logs and the terminal) are disabled with the reason
 * `docker.why.protected`; duplicate is disabled too (the copy would carry the protection). Logs only need the read
 * permission, which every viewer of the page has, so they are always visible. Terminal: only when running.
 */
export function containerRules(c: Container, caps: Caps): ContainerRules {
  const a = containerActions(c);
  const guard = (rule: Rule): Rule => (c.protected ? no(PROTECTED) : rule);
  const rule = {
    start: guard(when(a.start, 'docker.why.alreadyRunning')),
    stop: guard(when(a.stop, 'docker.why.notRunning')),
    restart: guard(when(a.restart, 'docker.why.notRunning')),
    pause: guard(when(a.pause, 'docker.why.notRunning')),
    unpause: guard(when(a.unpause, 'docker.why.notPaused')),
    kill: guard(when(a.kill, 'docker.why.notRunning')),
    remove: guard(ok),
    edit: guard(ok),
    duplicate: guard(ok),
    logs: ok,
    terminal: c.state === 'running' ? ok : no('docker.why.notRunning'),
  };
  return {
    start: seen(rule.start, caps.manage),
    stop: seen(rule.stop, caps.manage),
    restart: seen(rule.restart, caps.manage),
    pause: seen(rule.pause, caps.manage),
    unpause: seen(rule.unpause, caps.manage),
    kill: seen(rule.kill, caps.manage),
    remove: seen(rule.remove, caps.admin),
    edit: seen(rule.edit, caps.admin),
    duplicate: seen(rule.duplicate, caps.admin),
    logs: seen(rule.logs, true),
    terminal: seen(rule.terminal, !!caps.exec),
  };
}

export type BulkAction = 'start' | 'stop' | 'restart' | 'remove';

export interface BulkRule {
  /** The permission to see the bulk action. */
  visible: boolean;
  /** At least one selected container takes the action. */
  enabled: boolean;
  applicable: Container[];
  skipped: Array<{ container: Container; why: Why }>;
}

/** For a selection: per bulk action, the containers it applies to and the ones it skips (protected, wrong state). */
export function bulkRules(containers: Container[], caps: Caps): Record<BulkAction, BulkRule> {
  const build = (action: BulkAction, visible: boolean): BulkRule => {
    const applicable: Container[] = [];
    const skipped: BulkRule['skipped'] = [];
    for (const container of containers) {
      const rule = containerRules(container, caps)[action];
      if (rule.enabled) applicable.push(container);
      else skipped.push({ container, why: rule.why ?? { key: 'docker.why.notApplicable' } });
    }
    return { visible: visible && containers.length > 0, enabled: applicable.length > 0, applicable, skipped };
  };
  return {
    start: build('start', caps.manage),
    stop: build('stop', caps.manage),
    restart: build('restart', caps.manage),
    remove: build('remove', caps.admin),
  };
}

// --- images, volumes, networks

export interface ImageRules {
  remove: Rule;
  forceRemove: Rule;
  run: Rule;
  pull: Rule;
}

export function imageRules(image: Pick<Image, 'containers' | 'tags' | 'dangling'>): ImageRules {
  const tagged = image.tags.length > 0 && !image.dangling;
  return {
    remove: when(image.containers === 0, 'docker.why.imageInUse', { count: image.containers }),
    forceRemove: ok,
    run: when(tagged, 'docker.why.noTag'),
    pull: when(tagged, 'docker.why.noTag'),
  };
}

export function volumeRules(volume: Pick<Volume, 'inUse'>, usedBy = 0): { remove: Rule } {
  return { remove: when(!volume.inUse && usedBy <= 0, 'docker.why.volumeInUse', usedBy > 0 ? { count: usedBy } : undefined) };
}

/** `bridge` is the only built-in network containers may be attached to or detached from (not `host` or `none`). */
export function networkRules(network: Pick<Network, 'builtin' | 'name' | 'containers'>, attached?: number): { remove: Rule; connect: Rule; disconnect: Rule } {
  const count = Math.max(network.containers, attached ?? 0);
  const locked = network.builtin && network.name !== 'bridge';
  const attach = locked ? no('docker.why.networkBuiltin', { name: network.name }) : ok;
  return {
    remove: network.builtin ? no('docker.why.networkBuiltin', { name: network.name }) : when(count === 0, 'docker.why.networkInUse', { count }),
    connect: attach,
    disconnect: attach,
  };
}
