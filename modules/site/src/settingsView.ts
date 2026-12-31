import type { Site, SiteInput } from './api';

/** The Console's languages first, then other common ones (BCP-47 codes). */
export const CONSOLE_LANGUAGES = ['en', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ro', 'ru', 'zh'];
export const OTHER_LANGUAGES = ['ar', 'bg', 'cs', 'da', 'el', 'fi', 'he', 'hi', 'hr', 'hu', 'id', 'nb', 'nl', 'pl', 'sk', 'sv', 'th', 'tr', 'uk', 'vi'];
/** The language's name in the viewer's language, with its code. */
export function languageLabel(code: string): string {
  try {
    const name = new Intl.DisplayNames(undefined, { type: 'language' }).of(code);
    return name && name !== code ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}
export const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
export const MAX_HOSTS = 20;

export type SettingsProblem = 'prefixSlash' | 'prefixShape' | 'prefixReserved' | 'hostsTooMany' | 'hostInvalid' | 'baseUrlInvalid' | 'baseUrlSlash' | 'languageInvalid';

const count = (text: string) => [...text].length;
/** A rule for text that counts code points (the kit's `maxLength` counts UTF-16 units). */
export const tooLong = (max: number) => (value: string): { key: 'formTooLong'; params: { max: number } } | null => (count(value.trim()) > max ? { key: 'formTooLong', params: { max } } : null);

/** `''` (the site answers at the server's root) or one to three segments `/[a-z0-9][a-z0-9-]{0,62}`, the first not `api`, `ws` or `qd`. */
export function validatePrefix(value: string): SettingsProblem | null {
  if (value === '') return null;
  if (!value.startsWith('/')) return 'prefixSlash';
  if (!/^(\/[a-z0-9][a-z0-9-]{0,62}){1,3}$/.test(value)) return 'prefixShape';
  return ['api', 'ws', 'qd'].includes(value.split('/')[1]) ? 'prefixReserved' : null;
}

/** The host names of a text: one per line (a comma also separates), trimmed, lowercase, without blanks and repeats. */
export function parseHosts(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\n,]/)) {
    const host = raw.trim().toLowerCase();
    if (host && !out.includes(host)) out.push(host);
  }
  return out;
}
export const formatHosts = (hosts: string[]): string => hosts.join('\n');

/** At most 20 host names, each a plain name (letters, digits, dots, hyphens; no port, scheme or path). */
export function validateHosts(text: string): SettingsProblem | null {
  const hosts = parseHosts(text);
  if (hosts.length > MAX_HOSTS) return 'hostsTooMany';
  return hosts.every(h => h.length <= 253 && /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(h) && !h.includes('..')) ? null : 'hostInvalid';
}

/** `''` or an absolute http(s) address without a trailing slash. */
export function validateBaseUrl(value: string): SettingsProblem | null {
  const text = value.trim();
  if (text === '') return null;
  try {
    const url = new URL(text);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname) return 'baseUrlInvalid';
  } catch {
    return 'baseUrlInvalid';
  }
  return text.endsWith('/') ? 'baseUrlSlash' : null;
}

export const validateLanguage = (value: string): SettingsProblem | null => (LANGUAGE_PATTERN.test(value.trim()) ? null : 'languageInvalid');

/** The General section's values (the ids of the pictures and menus are '' for none). `titleOverride` is the optional title for the browser tab and search results ('' = the name). */
export type SiteForm = {
  name: string;
  titleOverride: string;
  description: string;
  language: string;
  logoMediaId: string | null;
  faviconMediaId: string | null;
  headerMenuId: string;
  footerMenuId: string;
  footerText: string;
};

export const siteFormFrom = (site: Site): SiteForm => ({
  name: site.name,
  titleOverride: site.title !== site.name ? site.title : '',
  description: site.description,
  language: site.language,
  logoMediaId: site.logoMediaId,
  faviconMediaId: site.faviconMediaId,
  headerMenuId: site.headerMenuId ?? '',
  footerMenuId: site.footerMenuId ?? '',
  footerText: site.footerText,
});

/** The title the server gets: the override, else the name (the server keeps both fields). */
export const titleOf = (values: Pick<SiteForm, 'name' | 'titleOverride'>): string => values.titleOverride.trim() || values.name.trim();

/** Whether the site shows the built-in header or footer (no part chosen as its default): then the header menu, footer menu and footer text matter. */
export const usesBuiltInChrome = (site: Pick<Site, 'header' | 'footer'>): boolean => site.header === null || site.footer === null;

/** The fields of the General section that differ from the site (what a save sends: `site:design` fields only). */
export function siteChanges(site: Site, values: SiteForm): SiteInput {
  const out: SiteInput = {};
  const text = (key: 'name' | 'description' | 'language' | 'footerText') => {
    const next = values[key].trim();
    if (next !== site[key]) out[key] = next;
  };
  (['name', 'description', 'language', 'footerText'] as const).forEach(text);
  const title = titleOf(values);
  if (title !== site.title) out.title = title;
  if (values.logoMediaId !== site.logoMediaId) out.logoMediaId = values.logoMediaId;
  if (values.faviconMediaId !== site.faviconMediaId) out.faviconMediaId = values.faviconMediaId;
  if (values.headerMenuId !== (site.headerMenuId ?? '')) out.headerMenuId = values.headerMenuId || null;
  if (values.footerMenuId !== (site.footerMenuId ?? '')) out.footerMenuId = values.footerMenuId || null;
  return out;
}

/** The fields of the Address section that differ from the site (`site:admin` fields only): the address of the control, and the public address ('' = derived). */
export function addressChanges(site: Site, address: { pathPrefix: string; hosts: string[] }, baseUrl: string, isolateHost?: boolean): SiteInput {
  const out: SiteInput = {};
  if (isolateHost !== undefined && isolateHost !== (site.isolateHost === true)) out.isolateHost = isolateHost;
  if (address.pathPrefix !== site.pathPrefix) out.pathPrefix = address.pathPrefix;
  if (address.hosts.join('\n') !== site.hosts.join('\n')) out.hosts = address.hosts;
  if (baseUrl.trim() !== site.baseUrl) out.baseUrl = baseUrl.trim();
  return out;
}
