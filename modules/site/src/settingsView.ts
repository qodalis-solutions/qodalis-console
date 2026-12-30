import type { Site, SiteInput } from './api';

/** The Console's languages first, then other common ones (BCP-47 codes). */
export const CONSOLE_LANGUAGES = ['en', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ro', 'ru', 'zh'];
export const OTHER_LANGUAGES = ['ar', 'bg', 'cs', 'da', 'el', 'fi', 'he', 'hi', 'hr', 'hu', 'id', 'nb', 'nl', 'pl', 'sk', 'sv', 'th', 'tr', 'uk', 'vi'];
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

/** The Site section's values (the ids of the pictures and menus are '' for none). */
export type SiteForm = {
  name: string;
  title: string;
  description: string;
  language: string;
  logoMediaId: string | null;
  faviconMediaId: string | null;
  headerMenuId: string;
  footerMenuId: string;
  footerText: string;
  /** The ids of the default header and footer parts ('' for the built-in ones). */
  header: string;
  footer: string;
};
/** The Address section's values (`hosts` one per line). */
export type AddressForm = {
  pathPrefix: string;
  hosts: string;
  baseUrl: string;
  indexable: boolean;
};

export const siteFormFrom = (site: Site): SiteForm => ({
  name: site.name,
  title: site.title,
  description: site.description,
  language: site.language,
  logoMediaId: site.logoMediaId,
  faviconMediaId: site.faviconMediaId,
  headerMenuId: site.headerMenuId ?? '',
  footerMenuId: site.footerMenuId ?? '',
  footerText: site.footerText,
  header: site.header ?? '',
  footer: site.footer ?? '',
});
export const addressFormFrom = (site: Site): AddressForm => ({ pathPrefix: site.pathPrefix, hosts: formatHosts(site.hosts), baseUrl: site.baseUrl, indexable: site.indexable });

/** The fields of the Site section that differ from the site (what a save sends: `site:design` fields only). */
export function siteChanges(site: Site, values: SiteForm): SiteInput {
  const out: SiteInput = {};
  const text = (key: 'name' | 'title' | 'description' | 'language' | 'footerText') => {
    const next = values[key].trim();
    if (next !== site[key]) out[key] = next;
  };
  (['name', 'title', 'description', 'language', 'footerText'] as const).forEach(text);
  if (values.logoMediaId !== site.logoMediaId) out.logoMediaId = values.logoMediaId;
  if (values.faviconMediaId !== site.faviconMediaId) out.faviconMediaId = values.faviconMediaId;
  if (values.headerMenuId !== (site.headerMenuId ?? '')) out.headerMenuId = values.headerMenuId || null;
  if (values.footerMenuId !== (site.footerMenuId ?? '')) out.footerMenuId = values.footerMenuId || null;
  if (values.header !== (site.header ?? '')) out.header = values.header || null;
  if (values.footer !== (site.footer ?? '')) out.footer = values.footer || null;
  // Changing the chrome is checked against the revision the form was loaded at (409 `conflict` when someone changed the site)
  if ('header' in out || 'footer' in out) out.revision = site.revision;
  return out;
}

/** The fields of the Address section that differ from the site (`site:admin` fields only). */
export function addressChanges(site: Site, values: AddressForm): SiteInput {
  const out: SiteInput = {};
  if (values.pathPrefix.trim() !== site.pathPrefix) out.pathPrefix = values.pathPrefix.trim();
  const hosts = parseHosts(values.hosts);
  if (hosts.join('\n') !== site.hosts.join('\n')) out.hosts = hosts;
  if (values.baseUrl.trim() !== site.baseUrl) out.baseUrl = values.baseUrl.trim();
  if (values.indexable !== site.indexable) out.indexable = values.indexable;
  return out;
}
