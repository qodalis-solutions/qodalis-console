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
 * Light look: a neutral gray page with white surfaces, white fields with a visible
 * border, and status colors dark enough to read on white and on their own tint.
 * Used when the mode is `light` (or `system` on a light OS).
 */
export const LIGHT_COLORS: ThemeColors = {
  primary: '#4f46e5',
  primaryHover: '#4338ca',
  onPrimary: '#ffffff',
  accent: '#6d28d9',
  background: '#f3f4f6',
  backgroundAccent: '#f8f9fb',
  sidebar: '#ffffff',
  surface: '#ffffff',
  popover: '#ffffff',
  control: 'rgba(17, 24, 39, 0.07)',
  controlHover: 'rgba(17, 24, 39, 0.12)',
  field: '#ffffff',
  fieldBorder: '#7f8794',
  border: '#dfe2e7',
  overlay: 'rgba(17, 24, 39, 0.5)',
  heading: '#111827',
  text: '#1f2937',
  muted: '#4b5563',
  subtle: '#5f6774',
  success: '#177030',
  warning: '#a44200',
  error: '#b81e29',
  info: '#085cc0',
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
