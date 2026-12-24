/**
 * Color tokens of the Console. Every color in the UI comes from one of these,
 * as the CSS custom property `--qcli-<kebab-name>` (e.g. `--qcli-primary-hover`).
 * Tailwind exposes each one as a color (`bg-primary`, `text-muted`,
 * `border-border/50`, ...), see tailwind.config.ts.
 *
 * Integrators override them through the admin plugin's `theme` option, which the
 * server publishes at `<Console>/theme.json` (see README, "Color scheme").
 */
export const THEME_TOKENS = [
  'primary',
  'primaryHover',
  'onPrimary',
  'accent',
  'background',
  'backgroundAccent',
  'sidebar',
  'surface',
  'popover',
  'control',
  'controlHover',
  'field',
  'fieldBorder',
  'border',
  'overlay',
  'heading',
  'text',
  'muted',
  'subtle',
  'success',
  'warning',
  'error',
  'info',
] as const;

export type ThemeToken = (typeof THEME_TOKENS)[number];
export type ThemeColors = Record<ThemeToken, string>;
export type ThemeMode = 'dark' | 'light' | 'system';

export interface ConsoleTheme {
  mode: ThemeMode;
  dark: ThemeColors;
  light: ThemeColors;
}

/**
 * Dark look: a deep navy page, darker than the CLI panel's gray-900, so cards, the
 * sidebar and popovers stand out as lighter layers. Indigo and violet accents as in
 * the panel, and status colors light enough to read on every layer and on their own tint.
 */
export const DARK_COLORS: ThemeColors = {
  primary: '#8a95f8',
  primaryHover: '#a5b4fc',
  onPrimary: '#0f1524',
  accent: '#a78bfa',
  background: '#0f1524',
  backgroundAccent: '#141b2b',
  sidebar: '#171f30',
  surface: 'rgba(255, 255, 255, 0.05)',
  popover: '#1a2233',
  control: 'rgba(255, 255, 255, 0.09)',
  controlHover: 'rgba(255, 255, 255, 0.14)',
  field: 'rgba(255, 255, 255, 0.05)',
  fieldBorder: '#7a8393',
  border: '#2c3648',
  overlay: 'rgba(0, 0, 0, 0.6)',
  heading: '#ffffff',
  text: 'rgba(255, 255, 255, 0.87)',
  muted: 'rgba(255, 255, 255, 0.66)',
  subtle: 'rgba(255, 255, 255, 0.54)',
  success: '#42ba53',
  warning: '#f08a42',
  error: '#fa7d77',
  info: '#5ea9ff',
};

/**
 * Light look: a cool gray page, a slightly lighter sidebar and near-white cards, so
 * the layers differ and the page is not a wall of white. Fields are white with a
 * visible border; text and status colors are dark enough to read on every layer
 * and on their own tint.
 * Used when the mode is `light` (or `system` on a light OS).
 */
export const LIGHT_COLORS: ThemeColors = {
  primary: '#4a41e0',
  primaryHover: '#4338ca',
  onPrimary: '#ffffff',
  accent: '#6d28d9',
  background: '#e6e9f0',
  backgroundAccent: '#eceef4',
  sidebar: '#f1f3f8',
  surface: '#f9fafc',
  popover: '#ffffff',
  control: 'rgba(15, 23, 42, 0.08)',
  controlHover: 'rgba(15, 23, 42, 0.14)',
  field: '#ffffff',
  fieldBorder: '#767f8d',
  border: '#ced4de',
  overlay: 'rgba(17, 24, 39, 0.5)',
  heading: '#0b1220',
  text: '#172033',
  muted: '#3b4658',
  subtle: '#515b6b',
  success: '#15682d',
  warning: '#993d00',
  error: '#ab1c26',
  info: '#0856b4',
};

export const DEFAULT_THEME: ConsoleTheme = {
  mode: 'dark',
  dark: DARK_COLORS,
  light: LIGHT_COLORS,
};

/** `primaryHover` -> `--qcli-primary-hover` */
export function cssVarName(token: ThemeToken): string {
  return `--qcli-${token.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`;
}
