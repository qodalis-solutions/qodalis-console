import { describe, expect, it } from 'vitest';
import { defaultTheme, renderPreview } from '@qodalis/site-engine';
import { contrastWarnings, contrasts, defaultThemeForm, formatRatio, themeFormFrom, themeFrom, themePreviewBundle, themeProblems, toColorInput } from './themeView';

describe('themeView', () => {
  it('round-trips the default theme through the form values', () => {
    expect(themeFrom(themeFormFrom(defaultTheme))).toEqual(defaultTheme);
    expect(themeFrom(defaultThemeForm())).toEqual(defaultTheme);
  });

  it('turns text that is no number into NaN, which the engine refuses', () => {
    const values = { ...themeFormFrom(defaultTheme), radius: '', containerWidth: '99999' };
    const problems = themeProblems(themeFrom(values));
    expect(problems.radius).toBeTruthy();
    expect(problems.containerWidth).toBe('out_of_range');
    expect(themeProblems(defaultTheme)).toEqual({});
  });

  it('reports a bad color by its path', () => {
    const values = { ...themeFormFrom(defaultTheme), 'colors.primary': 'zz' };
    expect(Object.keys(themeProblems(themeFrom(values)))).toEqual(['colors.primary']);
  });

  it('expands #rgb for the native color input', () => {
    expect(toColorInput('#abc')).toBe('#aabbcc');
    expect(toColorInput('#2F5BEA')).toBe('#2f5bea');
    expect(toColorInput('nope')).toBe('#000000');
  });

  it('checks four pairs, and the dark ones only with darkMode auto', () => {
    expect(contrasts(defaultTheme)).toHaveLength(8);
    expect(contrasts({ ...defaultTheme, darkMode: 'off' })).toHaveLength(4);
    expect(contrastWarnings(defaultTheme)).toEqual([]);
  });

  it('warns below 4.5:1 and rounds the shown ratio down', () => {
    const theme = { ...defaultTheme, colors: { ...defaultTheme.colors, text: '#777777', background: '#ffffff' } };
    const warnings = contrastWarnings(theme);
    expect(warnings.map(w => w.pair)).toContain('textBackground');
    expect(formatRatio(4.49)).toBe('4.4');
    expect(formatRatio(3.25)).toBe('3.2');
  });

  it('previews the theme on a fixed sample page, keeping the rest of the site', () => {
    const bundle = { engine: 1, site: { theme: defaultTheme, name: 'x', homePageId: 'h' }, pages: [{ id: 'h', path: '/', title: 'Home', document: { version: 1, blocks: [] } }, { id: 'o', path: '/o' }], forms: [] } as never;
    const next = themePreviewBundle(bundle, { ...defaultTheme, radius: 3 }) as unknown as { site: { theme: { radius: number }; name: string }; pages: Array<{ id: string; document: { blocks: Array<{ type: string }> } }>; forms: Array<{ id: string }> };
    expect(next.site.theme.radius).toBe(3);
    expect(next.site.name).toBe('x');
    expect(next.pages.map(p => p.id)).toEqual(['h', 'o']);
    expect(next.pages[0].document.blocks.map(b => b.type)).toEqual(['hero', 'section', 'cards', 'richText', 'stats', 'pricing', 'form']);
    expect(next.forms).toHaveLength(1);
  });

  it('the sample page is valid and renders with every token, in the dark colors when asked', () => {
    const bundle = { engine: 1, site: { theme: defaultTheme, name: 'x', homePageId: 'h' }, pages: [{ id: 'h', path: '/', title: 'Home', document: { version: 1, blocks: [] }, layout: 'default', seo: {}, inSitemap: true, updatedAt: '2026-01-01T00:00:00Z' }], forms: [], menus: [], media: [] } as never;
    const dark = { ...defaultTheme, colors: { ...defaultTheme.colors, background: '#ffffff' }, darkColors: { ...defaultTheme.darkColors, background: '#101010' }, darkMode: 'auto' as const };
    const light = renderPreview(themePreviewBundle(bundle, dark), 'h');
    expect(light).toContain('Primary button');
    expect(light).toContain('A headline in the heading font');
    expect(renderPreview(themePreviewBundle(bundle, dark, { dark: true }), 'h')).toContain('#101010');
  });
});
