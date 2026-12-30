import { contrastRatio, defaultTheme, validateTheme, type BundleForm, type BundlePage, type FontKey, type PageDocument, type Palette, type SiteBundle, type ThemeTokens } from '@qodalis/site-engine';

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

const SAMPLE_FORM_ID = 'theme-sample-form';
const link = { type: 'url', url: '#' } as const;

/** A fixed page that shows every theme token: background, surface, text, muted, primary, on-primary, border, radius, fonts and buttons. */
export function sampleThemeDocument(): PageDocument {
  return {
    version: 1,
    blocks: [
      {
        id: 'sample-hero', type: 'hero',
        settings: {
          eyebrow: 'Sample page', title: 'A headline in the heading font', text: 'Body text in the body font, with a [link](#) and **bold words**. Muted text shows in captions and small print.',
          layout: 'centered', primaryLabel: 'Primary button', primaryLink: link, secondaryLabel: 'Secondary button', secondaryLink: link,
        },
      },
      {
        id: 'sample-surface', type: 'section', settings: { background: 'surface', width: 'normal', padding: 'medium' },
        children: [
          { id: 'sample-features', type: 'features', settings: { title: 'Features on the surface color', text: 'Cards and panels use the surface and border colors.', columns: '3', items: [
            { icon: 'none', title: 'Fast', text: 'Short text under the title.' }, { icon: 'none', title: 'Simple', text: 'Another short text.' }, { icon: 'none', title: 'Yours', text: 'The last short text.' },
          ] } },
        ],
      },
      {
        id: 'sample-cards', type: 'cards',
        settings: { title: 'Cards', columns: '2', style: 'outlined', items: [
          { title: 'Outlined card', text: 'Uses the border color and the corner radius.', linkLabel: 'Read more', link },
          { title: 'Another card', text: 'Muted details and a link.', linkLabel: 'Open', link },
        ] },
      },
      { id: 'sample-text', type: 'richText', settings: { body: '## Rich text\n\nParagraphs use the text color. A [link](#) uses the primary color.\n\n- A list item\n- Another item\n\n> A quote in the muted color.', align: 'left', width: 'normal' } },
      { id: 'sample-stats', type: 'stats', settings: { columns: '3', items: [{ value: '99%', label: 'Satisfied' }, { value: '24/7', label: 'Support' }, { value: '10k', label: 'Visitors' }] } },
      {
        id: 'sample-pricing', type: 'pricing',
        settings: { title: 'Pricing', plans: [
          { name: 'Basic', price: '$9', period: 'month', description: 'For small sites', features: 'One site\nEmail support', buttonLabel: 'Choose', buttonLink: link, highlighted: false },
          { name: 'Pro', price: '$29', period: 'month', description: 'For growing sites', features: 'Ten sites\nPriority support', buttonLabel: 'Choose', buttonLink: link, highlighted: true },
        ] },
      },
      { id: 'sample-form', type: 'form', settings: { form: SAMPLE_FORM_ID, title: 'A form', text: 'Fields use the border color, the radius and the primary color for the focus.' } },
    ],
  };
}

/**
 * The bundle with another theme and a fixed sample page in place of the home page, so every token shows (the site's own header and footer
 * stay). `dark` previews the dark colors (the frame cannot switch the browser's color scheme).
 */
export function themePreviewBundle(bundle: SiteBundle, theme: ThemeTokens, options: { dark?: boolean } = {}): SiteBundle {
  // The mode asked for is forced: Light also turns the automatic dark mode off, or a device that prefers dark would show the dark colours
  const shown: ThemeTokens = options.dark ? { ...theme, colors: theme.darkColors, darkMode: 'off' } : { ...theme, darkMode: 'off' };
  const home = bundle.pages.find(p => p.id === bundle.site.homePageId);
  const sample: BundlePage = {
    id: bundle.site.homePageId, path: '/', title: 'Sample page', layout: 'default', document: sampleThemeDocument(),
    seo: { title: '', description: '', ogImageMediaId: null, canonicalUrl: '', noindex: false }, inSitemap: false, updatedAt: home?.updatedAt ?? '2026-01-01T00:00:00Z',
  };
  const form: BundleForm = {
    id: SAMPLE_FORM_ID, action: '#', fields: [{ name: 'name', label: 'Your name', type: 'text', required: true }, { name: 'email', label: 'Email', type: 'email', required: false }, { name: 'message', label: 'Message', type: 'textarea', required: false }],
    submitLabel: 'Send', successMessage: 'Thanks', errorMessage: 'Try again', consentLabel: null,
  };
  return {
    ...bundle,
    site: { ...bundle.site, theme: shown },
    pages: [sample, ...bundle.pages.filter(p => p.id !== sample.id)],
    forms: [form, ...bundle.forms.filter(f => f.id !== form.id)],
  };
}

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
