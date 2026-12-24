import { describe, expect, it } from 'vitest';
import { composite, contrastRatio, parseColor, withAlpha, type Rgb } from './contrast';
import { TAG_PALETTE } from './tagColors';
import { DARK_COLORS, LIGHT_COLORS, type ThemeColors } from './tokens';

describe('parseColor', () => {
  it('reads hex and rgb() forms', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255, 1]);
    expect(parseColor('#4f46e5')).toEqual([79, 70, 229, 1]);
    expect(parseColor('#00000080')[3]).toBeCloseTo(0.5, 2);
    expect(parseColor('rgb(1, 2, 3)')).toEqual([1, 2, 3, 1]);
    expect(parseColor('rgba(17, 24, 39, 0.07)')).toEqual([17, 24, 39, 0.07]);
    expect(parseColor('rgb(1 2 3 / 0.5)')).toEqual([1, 2, 3, 0.5]);
  });
  it('throws on anything else', () => {
    expect(() => parseColor('red')).toThrow();
    expect(() => parseColor('#12')).toThrow();
    expect(() => parseColor('hsl(0, 0%, 0%)')).toThrow();
  });
});

describe('contrastRatio', () => {
  it('matches WCAG', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    const gray = parseColor('#777777').slice(0, 3) as Rgb;
    expect(contrastRatio(gray, [255, 255, 255])).toBeCloseTo(4.48, 2);
  });
  it('composites and applies alpha', () => {
    expect(composite([0, 0, 0, 0.5], [255, 255, 255])).toEqual([127.5, 127.5, 127.5]);
    expect(withAlpha('#ffffff', 0.15)).toBe('rgba(255, 255, 255, 0.15)');
  });
});

const rgb = (c: string) => parseColor(c).slice(0, 3) as Rgb;
const over = (top: string, under: Rgb) => composite(parseColor(top), under);

/** The opaque backdrops text and controls sit on. */
function backdrops(t: ThemeColors): [string, Rgb][] {
  const bg = rgb(t.background);
  const accent = rgb(t.backgroundAccent);
  return [
    ['background', bg],
    ['backgroundAccent', accent],
    ['sidebar', rgb(t.sidebar)],
    ['popover', rgb(t.popover)],
    ['surface over background', over(t.surface, bg)],
    ['surface over backgroundAccent', over(t.surface, accent)],
  ];
}

function atLeast(min: number, label: string, a: Rgb, b: Rgb) {
  expect(contrastRatio(a, b), `${label}: ${contrastRatio(a, b).toFixed(2)}:1`).toBeGreaterThanOrEqual(min);
}

function suite(scheme: 'light' | 'dark', t: ThemeColors) {
  const all = backdrops(t);
  const textTokens: (keyof ThemeColors)[] = ['heading', 'text', 'muted', 'subtle'];
  const inkTokens: (keyof ThemeColors)[] = ['primary', 'accent', 'success', 'warning', 'error', 'info'];

  describe(`${scheme} colors`, () => {
    it.each(all.flatMap(([n, b]) => textTokens.map(k => [k, n, b] as const)))('%s on %s >= 4.5', (k, n, b) => {
      atLeast(4.5, `${k} on ${n}`, rgb(t[k]), b);
    });

    it.each(all.flatMap(([n, b]) => inkTokens.map(k => [k, n, b] as const)))('%s as text on %s >= 4.5', (k, n, b) => {
      atLeast(4.5, `${k} on ${n}`, rgb(t[k]), b);
    });

    it.each(['primary', 'primaryHover'] as const)('onPrimary on %s >= 4.5', k => {
      atLeast(4.5, `onPrimary on ${k}`, rgb(t.onPrimary), rgb(t[k]));
    });

    const field = rgb(t.fieldBorder);
    it.each(all.map(([n, b]) => [n, over(t.field, b)] as const))('fieldBorder against field over %s >= 3', (n, f) => {
      atLeast(3, `fieldBorder on field over ${n}`, field, f);
    });

    it.each(all.flatMap(([n, b]) => textTokens.map(k => [k, n, over(t.control, b)] as const)))('%s on control over %s >= 4.5', (k, n, c) => {
      atLeast(4.5, `${k} on control over ${n}`, rgb(t[k]), c);
    });

    const statuses = ['success', 'warning', 'error', 'info'] as const;
    it.each(all.flatMap(([n, b]) => statuses.map(k => [k, n, over(withAlpha(t[k], 0.15), b)] as const)))('%s on its 15% tint over %s >= 4.5', (k, n, tint) => {
      atLeast(4.5, `${k} on tint over ${n}`, rgb(t[k]), tint);
    });

    const navs: [string, Rgb][] = [['sidebar', rgb(t.sidebar)], ['popover', rgb(t.popover)]];
    const navPairs = navs.flatMap(([n, b]) => (['accent', 'primary'] as const).map(k => [k, n, over(withAlpha(t.primary, 0.15), b)] as const));
    it.each(navPairs)('%s on primary 15%% over %s >= 4.5', (k, n, tint) => {
      atLeast(4.5, `${k} on primary tint over ${n}`, rgb(t[k]), tint);
    });

    it.each(all)('fieldBorder against %s >= 3', (n, b) => {
      atLeast(3, `fieldBorder on ${n}`, field, b);
    });

    it.each(TAG_PALETTE.map(h => [h.name, h[scheme]] as const))('tag hue %s reads on its chip and when selected', (name, s) => {
      for (const [n, b] of all) atLeast(4.5, `${name} tag on ${n}`, rgb(s.fg), over(s.bg, b));
      atLeast(4.5, `${name} selected`, rgb(s.onSolid), rgb(s.solid));
    });
  });
}

suite('light', LIGHT_COLORS);
suite('dark', DARK_COLORS);
