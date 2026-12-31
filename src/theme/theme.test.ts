import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { buildThemeCss, isColor, loadTheme, resolveTheme } from './theme';
import { DARK_COLORS, DEFAULT_THEME, LIGHT_COLORS, THEME_TOKENS, cssVarName } from './tokens';

describe('isColor', () => {
  it.each([
    '#fff', '#ffff', '#4f46e5', '#4f46e5cc', 'rgb(1, 2, 3)', 'rgba(255,255,255,0.04)',
    'rgb(1 2 3 / 50%)', 'hsl(240deg 100% 50%)', 'oklch(0.7 0.1 250)', 'transparent', 'rebeccapurple',
  ])('accepts %s', value => {
    expect(isColor(value)).toBe(true);
  });

  it.each([
    '', '#ggg', '#12345', 'red;}body{display:none', 'url(https://x)', 'var(--x)',
    'rgb(1,2,3);color:red', 'expression(alert(1))', '"red"', 'rgb(calc(1),2,3)', 42, null, 'x'.repeat(101),
  ])('rejects %s', value => {
    expect(isColor(value)).toBe(false);
  });
});

describe('resolveTheme', () => {
  it('returns the defaults for an empty or malformed document', () => {
    expect(resolveTheme(undefined)).toEqual(DEFAULT_THEME);
    expect(resolveTheme('nope')).toEqual(DEFAULT_THEME);
    expect(resolveTheme({})).toEqual(DEFAULT_THEME);
  });

  it('merges overrides over each scheme', () => {
    const theme = resolveTheme({ mode: 'system', dark: { primary: '#4f9be0' }, light: { background: '#f1f6fa' } });
    expect(theme.mode).toBe('system');
    expect(theme.dark).toEqual({ ...DARK_COLORS, primary: '#4f9be0' });
    expect(theme.light).toEqual({ ...LIGHT_COLORS, background: '#f1f6fa' });
  });

  it('drops unknown tokens, invalid colors and an invalid mode', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const theme = resolveTheme({
      mode: 'neon',
      dark: { primary: 'red;}*{display:none', nope: '#fff', text: '#eee' },
      light: ['#fff'],
    });
    expect(theme.mode).toBe('dark');
    expect(theme.dark).toEqual({ ...DARK_COLORS, text: '#eee' });
    expect(theme.light).toEqual(LIGHT_COLORS);
    expect(warn).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });
});

describe('buildThemeCss', () => {
  it('defines every token for both schemes', () => {
    const css = buildThemeCss(DEFAULT_THEME);
    for (const token of THEME_TOKENS) {
      expect(css).toContain(`${cssVarName(token)}: ${DARK_COLORS[token]};`);
      expect(css).toContain(`${cssVarName(token)}: ${LIGHT_COLORS[token]};`);
    }
    expect(css).toContain(':root[data-qd-theme="light"]');
    expect(cssVarName('primaryHover')).toBe('--qd-primary-hover');
    // The tag palette sits next to the tokens, so tags follow the scheme
    expect(css).toContain('--qd-tag-0-fg:');
  });

  it('has a valid default for every token', () => {
    for (const token of THEME_TOKENS) {
      expect(isColor(DARK_COLORS[token])).toBe(true);
      expect(isColor(LIGHT_COLORS[token])).toBe(true);
    }
  });
});

describe('loadTheme', () => {
  it('reads the server theme', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ mode: 'light', light: { primary: '#2a6bba' } }))));
    const theme = await loadTheme('/qd/admin/theme.json');
    expect(theme.mode).toBe('light');
    expect(theme.light.primary).toBe('#2a6bba');
    vi.unstubAllGlobals();
  });

  it('falls back to the defaults when the theme is missing or not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));
    expect(await loadTheme('/theme.json')).toEqual(DEFAULT_THEME);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>')));
    expect(await loadTheme('/theme.json')).toEqual(DEFAULT_THEME);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await loadTheme('/theme.json')).toEqual(DEFAULT_THEME);
    vi.unstubAllGlobals();
  });
});

describe('components', () => {
  const root = join(__dirname, '..', '..');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap(name => {
      if (name === 'node_modules' || name === 'dist') return [];
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });
  /** Every source of the app, the kit, the modules and the portal. */
  const sources = [
    join(root, 'src'),
    join(root, 'kit', 'src'),
    ...readdirSync(join(root, 'modules')).map(m => join(root, 'modules', m, 'src')).filter(d => existsSync(d)),
    join(root, 'portal', 'src'),
  ].flatMap(files);
  const rel = (file: string) => relative(root, file).split(sep).join('/');
  // Files that define colors or hold text, not use colors
  const definesColors = (file: string) => /^(src|kit\/src)\/theme\//.test(rel(file)) || rel(file).startsWith('src/i18n/') || /\/messages\.[a-z]{2}\.ts$/.test(rel(file)) || rel(file).startsWith('portal/src/test/') || /\/(tokens|tagColors|contrast[\w.]*|terminalColors)\.ts$/.test(rel(file));
  // `bg-surface-solid` is the kit preset's utility (the surface painted over the opaque page color), not a color of its own
  const tokenNames = new Set([...THEME_TOKENS.map(t => t.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)), 'surface-solid']);
  const colorUtility = /(?:^|[\s"'`:])(?:bg|text|border|divide|ring|from|via|to|placeholder|fill|stroke|outline|shadow|decoration|accent|caret)-([a-z]+(?:-[a-z]+)*?)(?:-\d{2,3})?(?:\/[\w.[\]]+)?(?=[\s"'`}])/g;
  const nonColor = /^(?:xs|sm|base|lg|xl|\dxl|left|right|center|justify|start|end|ellipsis|clip|wrap|nowrap|balance|pretty|r|l|t|b|x|y|0|2|4|8|none|solid|dashed|dotted|double|collapse|separate|opacity|transparent|current|inherit|gradient-to-[a-z]+|clip-[a-z]+|fixed|local|scroll|auto|cover|contain|no-repeat|repeat|top|bottom|origin-[a-z]+|offset-\d+|inset)$/;

  // Deliberate exceptions, by file: the literal or utility, and why
  const COLOR_EXCEPTIONS: Record<string, { literal?: string; utilities?: string[] }> = {
    // An alpha mask (the color never shows) and a neutral black drop shadow
    'src/index.css': { literal: 'mask alpha and neutral shadow' },
    // The portal's syntax-highlight palette: its own tokens (--qp-*) for code blocks, dark and light
    'portal/src/index.css': { literal: 'code highlight palette tokens' },
    // The input's example value is text (a hex color), not a color in use
    'modules/content/src/SourcesTab.tsx': { literal: 'placeholder text' },
    // The scrim behind a phone's dropdown is black in both schemes, like the overlay token's base
    'kit/src/components/select/Listbox.tsx': { utilities: ['bg-black/40'] },
    // The diagram export writes the theme's colours into a file that stands alone; these are the fallbacks when a token is not set
    'modules/data-explorer/src/relations/exportDiagram.ts': { literal: 'fallback colours of a stand-alone SVG' },
    // Email HTML is written for a white page, whatever the scheme
    'modules/messaging/src/HtmlFrame.tsx': { utilities: ['bg-white'] },
    // A site preview is a web page written for a white page, whatever the scheme; the selection outline of the editor's preview and the theme tab's colour helpers and example are site colours, not Console ones
    'modules/site/src/PreviewFrame.tsx': { utilities: ['bg-white'] },
    'modules/site/src/editor/PreviewPane.tsx': { utilities: ['bg-white'] },
    'modules/site/src/editor/previewAttach.ts': { literal: 'selection outline colour inside the previewed site' },
    'modules/site/src/themeView.ts': { literal: 'hex colour helpers of the site theme' },
    'modules/site/src/messages/en.theme.ts': { literal: 'example of a hex colour in a message' },
    // A page preview is written for a white page, like PreviewFrame
    'kit/src/components/ScaledPreview.tsx': { utilities: ['bg-white'] },
    // Test data: a recipe key is text, and a theme's colours are what the server sends
    'modules/site/src/test/actionsFake.ts': { utilities: ['from-recipe'] },
    'modules/site/src/test/themesFake.ts': { literal: 'colours of a theme in test data' },
    // The letterbox around a film is black whatever the scheme
    'modules/filesystem/src/Preview.tsx': { utilities: ['bg-black'] },
    // A flow's id in test data is text, not a color
    'modules/flows/src/test/fixtures.ts': { utilities: ['from-file'] },
    // Status and label colors in test data are what the server sends, not colors in use
    'modules/tasks/src/test/fixtures.ts': { literal: 'status colors of the server answers' },
    // A swatch of the SITE's built-in dark and light colours (the visitor's page, not the Console's scheme)
    'modules/site/src/editor/StyleTab.tsx': { literal: 'the site\'s own dark and light colours' },
    // The spinner's top edge in the primary color: a side utility of a token
    'modules/jobs/src/definitions/TestRunDialog.tsx': { utilities: ['border-t-primary'] },
  };

  it('use only theme tokens for colors', () => {
    expect(sources.length).toBeGreaterThan(100);
    const offenders: string[] = [];
    for (const file of sources) {
      if (definesColors(file)) continue;
      const source = readFileSync(file, 'utf8');
      const exception = COLOR_EXCEPTIONS[rel(file)];
      if (!exception?.literal && /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(source)) offenders.push(`${rel(file)}: literal color`);
      for (const match of source.matchAll(colorUtility)) {
        const name = match[1];
        const used = match[0].trim().replace(/^[:"'`]/, '');
        if (!nonColor.test(name) && !tokenNames.has(name) && !exception?.utilities?.includes(used)) offenders.push(`${rel(file)}: ${match[0].trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  /**
   * Resting separators, outlines and fills are full strength: `border-border` at 50% is gone on a light card and
   * `bg-control` at 40% is 3% black. Reduced strength is only for a disabled or unavailable look, listed here.
   */
  const FAINT = /(?:border|divide|bg)-border\/\d+|bg-control\/\d+/g;
  const FAINT_ALLOWED: Record<string, string[]> = {
    // A disabled plugin's card
    'src/pages/plugins/PluginsPage.tsx': ['border-border/50'],
    // An unavailable chip (also struck through and at 60% opacity)
    'src/pages/plugins/ServerPluginParts.tsx': ['border-border/50'],
    'src/pages/plugins/ServerPluginDetails.tsx': ['border-border/50'],
  };

  it('keep separators and control fills at full strength', () => {
    const offenders: string[] = [];
    for (const file of sources) {
      const allowed = FAINT_ALLOWED[rel(file)] ?? [];
      for (const match of readFileSync(file, 'utf8').matchAll(FAINT)) {
        if (!allowed.includes(match[0])) offenders.push(`${rel(file)}: ${match[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
