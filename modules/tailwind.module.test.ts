// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import { moduleExtensionIds, moduleTailwind } from './tailwind.module.js';

const CONFIGS = import.meta.glob<{ default: { important: string } }>('./*/tailwind.config.js', { eager: true });
const PACKAGES = import.meta.glob<{ name: string }>('./*/package.json', { eager: true, import: 'default' });

/** A module's stylesheet, built from its real Tailwind config, for a page of `html`. */
async function moduleCss(name: string, html: string): Promise<postcss.Root> {
  const config = { ...(await import(`./${name}/tailwind.config.js`)).default, content: [{ raw: html, extension: 'html' }] };
  return postcss.parse((await postcss([tailwind(config)]).process('@tailwind utilities;', { from: undefined })).css);
}

function rulesFor(root: postcss.Root, utility: string): postcss.Rule[] {
  const found: postcss.Rule[] = [];
  root.walkRules(rule => {
    if (rule.selector.endsWith(utility)) found.push(rule);
  });
  return found;
}

function mount(id: string | null, inner: string): HTMLElement {
  const target = document.createElement('div');
  target.className = 'qcli-extension';
  if (id) target.setAttribute('data-qcli-ext', id);
  target.innerHTML = inner;
  document.body.appendChild(target);
  return target;
}

describe('module ids', () => {
  it('come from the package name, or from qodalis.extensionIds', () => {
    expect(moduleExtensionIds({ name: '@qodalis/console-module-flows' })).toEqual(['flows']);
    expect(moduleExtensionIds({ name: '@qodalis/cli-dashboard-module-data-explorer' })).toEqual(['data-explorer']);
    expect(moduleExtensionIds({ name: '@qodalis/console-module-users', qodalis: { extensionIds: ['users', 'account'] } })).toEqual(['users', 'account']);
    expect(() => moduleExtensionIds({ name: 'my-module' })).toThrow(/extensionIds/);
  });

  it.each(Object.keys(CONFIGS))('%s: the stylesheet is scoped to the id the servers register the module under', path => {
    const dir = path.split('/')[1];
    const id = PACKAGES[`./${dir}/package.json`].name.replace('@qodalis/console-module-', '');
    const important = CONFIGS[path].default.important;
    expect(important).toContain(`[data-qcli-ext="${id}"]`);
    expect(important).toContain(':not([data-qcli-ext], [data-qcli-overlays])');
    // the users module is also registered as `account` (the account menu)
    expect(important.includes('[data-qcli-ext="account"]')).toBe(dir === 'users');
  });

  it('moduleTailwind reads the package.json beside the config', () => {
    expect(moduleTailwind(pathToFileURL(resolve(process.cwd(), 'modules/flows/tailwind.config.js')).href).important).toContain('data-qcli-ext="flows"');
  });
});

describe('two modules\' stylesheets loaded together', () => {
  it('a later module\'s `.hidden` does not hide the earlier module\'s `hidden sm:table-cell` column (the Flows list after the home page)', async () => {
    const html = '<div class="hidden sm:table-cell">Status</div>';
    const flows = await moduleCss('flows', html);
    const weather = await moduleCss('weather', html);
    const column = mount('flows', html).firstElementChild!;

    const [flowsHidden] = rulesFor(flows, ' .hidden');
    const [weatherHidden] = rulesFor(weather, ' .hidden');
    const [flowsCell] = rulesFor(flows, ' .sm\\:table-cell');
    // jsdom has no media queries, so the rules' selectors are what is compared
    expect(column.matches(flowsHidden.selector)).toBe(true);
    expect(column.matches(flowsCell.selector)).toBe(true);
    expect(column.matches(weatherHidden.selector)).toBe(false);
  });

  it('a module\'s own rules still apply on a Console that sets the class alone', async () => {
    const html = '<div class="hidden sm:table-cell">Status</div>';
    const column = mount(null, html).firstElementChild!;
    const [hidden] = rulesFor(await moduleCss('flows', html), ' .hidden');
    expect(column.matches(hidden.selector)).toBe(true);
  });

  it('a module built before the attribute (`.qcli-extension .x`) is not reached by the new module\'s rules in its own mount, and still matches anywhere', async () => {
    const html = '<div class="hidden">Status</div>';
    const oldMount = mount('jobs', html).firstElementChild!;
    const [flowsHidden] = rulesFor(await moduleCss('flows', html), ' .hidden');
    expect(oldMount.matches(flowsHidden.selector)).toBe(false);
    expect(oldMount.matches('.qcli-extension .hidden')).toBe(true);
  });
});
