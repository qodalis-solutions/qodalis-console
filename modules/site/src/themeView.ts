import { contrastRatio, defaultTheme, validateTheme, type FontKey, type Palette, type SiteBundle, type ThemeTokens } from '@qodalis/site-engine';

export const FONT_KEYS: FontKey[] = ['system-sans', 'system-serif', 'system-mono', 'humanist', 'geometric', 'classic'];
export const SCALES: ThemeTokens['scale'][] = ['compact', 'regular', 'spacious'];
export const PALETTE_KEYS: Array<keyof Palette> = ['background', 'surface', 'text', 'muted', 'primary', 'primaryText', 'border'];
/** The readable minimum of the WCAG for body text. */
export const MIN_CONTRAST = 4.5;

/** The theme form's values: every field is text (as typed), the palettes flat as `colors.<name>` and `darkColors.<name>`. */
export type ThemeForm = {
  [K in `colors.${keyof Palette}` | `darkColors.${keyof Palette}`]: string;
} & {
  darkMode: string;
  fontBody: string;
  fontHeading: string;
  scale: string;
  radius: string;
  containerWidth: string;
  buttonStyle: string;
};

export function themeFormFrom(theme: ThemeTokens): ThemeForm {
  const out: Record<string, string> = {
    darkMode: theme.darkMode,
    fontBody: theme.fontBody,
    fontHeading: theme.fontHeading,
    scale: theme.scale,
    radius: String(theme.radius),
    containerWidth: String(theme.containerWidth),
    buttonStyle: theme.buttonStyle,
  };
  for (const key of PALETTE_KEYS) {
    out[`colors.${key}`] = theme.colors[key];
    out[`darkColors.${key}`] = theme.darkColors[key];
  }
  return out as ThemeForm;
}

const num = (text: string) => (text.trim() === '' ? NaN : Number(text));

/** The tokens of the form's values (a number that is not one stays NaN, which `validateTheme` refuses). */
export function themeFrom(values: ThemeForm): ThemeTokens {
  const palette = (prefix: 'colors' | 'darkColors') =>
    Object.fromEntries(PALETTE_KEYS.map(key => [key, values[`${prefix}.${key}`].trim()])) as unknown as Palette;
  return {
    colors: palette('colors'),
    darkMode: values.darkMode as ThemeTokens['darkMode'],
    darkColors: palette('darkColors'),
    fontBody: values.fontBody as FontKey,
    fontHeading: values.fontHeading as FontKey,
    scale: values.scale as ThemeTokens['scale'],
    radius: num(values.radius),
    containerWidth: num(values.containerWidth),
    buttonStyle: values.buttonStyle as ThemeTokens['buttonStyle'],
  };
}

export const defaultThemeForm = (): ThemeForm => themeFormFrom(defaultTheme);

/** The engine's refusals of the tokens by path (`colors.primary`, `radius`) with their code. */
export function themeProblems(theme: ThemeTokens): Record<string, string> {
  const out: Record<string, string> = {};
  for (const error of validateTheme(theme)) if (!(error.path in out)) out[error.path] = error.code;
  return out;
}

/** The bundle with another theme (the live preview of a draft theme). */
export const themePreviewBundle = (bundle: SiteBundle, theme: ThemeTokens): SiteBundle => ({ ...bundle, site: { ...bundle.site, theme } });

/** `#abc` as `#aabbcc` (what a native colour input takes); '#000000' when the text is not a colour. */
export function toColorInput(text: string): string {
  const hex = text.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) return hex.toLowerCase();
  const short = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(hex);
  return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase() : '#000000';
}

export type ContrastPair = 'textBackground' | 'textSurface' | 'mutedBackground' | 'primaryTextPrimary';
const PAIRS: Array<[ContrastPair, keyof Palette, keyof Palette]> = [
  ['textBackground', 'text', 'background'],
  ['textSurface', 'text', 'surface'],
  ['mutedBackground', 'muted', 'background'],
  ['primaryTextPrimary', 'primaryText', 'primary'],
];

export interface Contrast {
  palette: 'light' | 'dark';
  pair: ContrastPair;
  ratio: number;
}

/** Every checked pair of the palette (and of the dark palette when `darkMode` is `auto`) with its ratio. */
export function contrasts(theme: ThemeTokens): Contrast[] {
  const out: Contrast[] = [];
  const sets: Array<['light' | 'dark', Palette]> = [['light', theme.colors]];
  if (theme.darkMode === 'auto') sets.push(['dark', theme.darkColors]);
  for (const [palette, colors] of sets) for (const [pair, a, b] of PAIRS) out.push({ palette, pair, ratio: contrastRatio(colors[a], colors[b]) });
  return out;
}

/** The pairs below 4.5:1 (warnings: they never block a save). */
export const contrastWarnings = (theme: ThemeTokens): Contrast[] => contrasts(theme).filter(c => c.ratio < MIN_CONTRAST);

/** A ratio as text with one decimal, rounded down so that a ratio under the minimum never shows as it. */
export const formatRatio = (ratio: number): string => (Math.floor(ratio * 10) / 10).toFixed(1);
