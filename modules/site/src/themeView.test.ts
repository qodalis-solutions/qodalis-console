import { describe, expect, it } from 'vitest';
import { defaultTheme } from '@qodalis/site-engine';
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

  it('replaces only the theme of a bundle', () => {
    const bundle = { engine: 1, site: { theme: defaultTheme, name: 'x' }, pages: [] } as never;
    const next = themePreviewBundle(bundle, { ...defaultTheme, radius: 3 }) as unknown as { site: { theme: { radius: number }; name: string } };
    expect(next.site.theme.radius).toBe(3);
    expect(next.site.name).toBe('x');
  });
});
