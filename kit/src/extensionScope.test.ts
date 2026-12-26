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
    expect(extensionScope('flows')).toBe(':is(.qcli-extension[data-qcli-ext="flows"], .qcli-extension:not([data-qcli-ext]))');
    expect(EXTENSION_SCOPE).toBe('qcli-extension');
    expect(EXTENSION_ID_ATTRIBUTE).toBe('data-qcli-ext');
  });

  it('takes several ids for one build registered more than once', () => {
    expect(extensionScope(['users', 'account'])).toBe(
      ':is(.qcli-extension[data-qcli-ext="users"], .qcli-extension[data-qcli-ext="account"], .qcli-extension:not([data-qcli-ext]))',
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
    expect(out).toMatch(/@media \(min-width: 640px\) \{\s*:is\(\.qcli-extension\[data-qcli-ext="flows"\], \.qcli-extension:not\(\[data-qcli-ext\]\)\) \.sm\\:table-cell/);
    expect(out).toContain(`${scope} .hover\\:bg-primary:hover`);
    expect(out).toContain(`${scope} :is(.group:hover .group-hover\\:underline)`);
    expect(out).toContain(`${scope} .md\\:hover\\:flex:hover`);
  });
});
