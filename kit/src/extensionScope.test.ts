// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import preset from './theme/tailwind-preset';
import { EXTENSION_ID_ATTRIBUTE, EXTENSION_SCOPE, extensionScope } from './extensionScope';

async function build(important: string, html: string): Promise<string> {
  const result = await postcss([
    tailwind({ presets: [preset], content: [{ raw: html, extension: 'html' }], corePlugins: { preflight: false }, important } as never),
  ]).process('@tailwind utilities;', { from: undefined });
  return result.css;
}

describe('extensionScope', () => {
  it('scopes to the extension\'s own mounts and to a mount of an older Console that sets the class alone', () => {
    expect(extensionScope('flows')).toBe(
      ':is(.qcli-extension[data-qcli-ext="flows"], .qcli-extension:not([data-qcli-ext], [data-qcli-overlays]))',
    );
    expect(EXTENSION_SCOPE).toBe('qcli-extension');
    expect(EXTENSION_ID_ATTRIBUTE).toBe('data-qcli-ext');
  });

  it('takes several ids for one build registered more than once', () => {
    expect(extensionScope(['users', 'account'])).toBe(
      ':is(.qcli-extension[data-qcli-ext="users"], .qcli-extension[data-qcli-ext="account"], .qcli-extension:not([data-qcli-ext], [data-qcli-overlays]))',
    );
  });

  it('refuses a missing or invalid id (it would end up in a selector)', () => {
    expect(() => extensionScope([])).toThrow();
    expect(() => extensionScope('Flows')).toThrow(/not an extension id/);
    expect(() => extensionScope('a"],body{')).toThrow(/not an extension id/);
  });

  it('is accepted by Tailwind as `important` and kept by variants', async () => {
    const scope = extensionScope('flows');
    const out = await build(scope, '<td class="hidden sm:table-cell hover:bg-primary group-hover:underline md:hover:flex">');
    expect(out).toContain(`${scope} .hidden`);
    expect(out).toMatch(/@media \(min-width: 640px\) \{\s*:is\(.*\) \.sm\\:table-cell/);
    expect(out).toContain(`${scope} .hover\\:bg-primary:hover`);
    expect(out).toContain(`${scope} :is(.group:hover .group-hover\\:underline)`);
    expect(out).toContain(`${scope} .md\\:hover\\:flex:hover`);
  });
});

describe('which elements the selector reaches (a new module `flows`)', () => {
  const selector = `${extensionScope('flows')} .x`;

  /** What a module built before / after this change puts on the elements it renders, on a host before / after it. */
  function element(kind: 'mount' | 'overlay', attribute: string | null): Element {
    const root = document.createElement('div');
    root.className = EXTENSION_SCOPE;
    if (kind === 'overlay') root.setAttribute('data-qcli-overlays', '');
    if (attribute) root.setAttribute(EXTENSION_ID_ATTRIBUTE, attribute);
    const inner = document.createElement('span');
    inner.className = 'x';
    root.appendChild(inner);
    document.body.appendChild(root);
    return inner;
  }

  it('reaches its own mount and its own overlay root, set by its kit, on a host with and without the attribute', () => {
    expect(element('mount', 'flows').matches(selector)).toBe(true);
    expect(element('overlay', 'flows').matches(selector)).toBe(true);
  });

  it('never reaches the mount or the overlay root of another module built with this kit', () => {
    expect(element('mount', 'jobs').matches(selector)).toBe(false);
    expect(element('overlay', 'jobs').matches(selector)).toBe(false);
  });

  it('does not reach the overlay root of a module built with an older kit (class and data-qcli-overlays only), on any host', () => {
    expect(element('overlay', null).matches(selector)).toBe(false);
  });

  it('does not reach the mount of an older module on a host that sets the attribute', () => {
    expect(element('mount', 'jobs').matches(selector)).toBe(false);
  });

  it('still reaches the mount of an older module on a host without the attribute (the fallback; nothing a module can do about it)', () => {
    expect(element('mount', null).matches(selector)).toBe(true);
  });
});
