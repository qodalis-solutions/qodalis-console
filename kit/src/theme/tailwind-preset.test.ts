import { describe, expect, it } from 'vitest';
import resolveConfig from 'tailwindcss/resolveConfig';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import preset from './tailwind-preset';

async function css(extra: Record<string, unknown> = {}): Promise<string> {
  const result = await postcss([
    tailwind({ presets: [preset], content: [{ raw: '<th class="sticky bg-surface-solid">', extension: 'html' }], corePlugins: { preflight: false }, ...extra } as never),
  ]).process('@tailwind utilities;', { from: undefined });
  return result.css;
}

describe('tailwind preset: bg-surface-solid', () => {
  it('is registered as a plugin of the preset', () => {
    expect(preset.plugins).toHaveLength(1);
    expect(resolveConfig({ presets: [preset], content: [] } as never).plugins?.length).toBeGreaterThan(0);
  });

  it('paints the surface over the opaque page color', async () => {
    const out = await css();
    expect(out).toContain('.bg-surface-solid');
    expect(out).toContain('background-color: var(--qcli-background)');
    expect(out).toContain('background-image: linear-gradient(var(--qcli-surface), var(--qcli-surface))');
  });

  it('is scoped by the extensions\' important selector like every utility', async () => {
    const out = await css({ important: '.qcli-extension' });
    expect(out).toMatch(/\.qcli-extension\s+\.bg-surface-solid/);
  });
});
