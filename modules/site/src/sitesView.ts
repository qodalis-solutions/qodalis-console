import type { Site } from './api';

/** One path segment of a site's prefix (`/docs`): lowercase letters, digits and hyphens, at most 63 characters. */
const SEGMENT = /^\/[a-z0-9][a-z0-9-]{0,62}$/;
/** The first segment is never one of the server's own. */
export const RESERVED_PREFIXES = ['api', 'ws', 'qd'];
export const MAX_PREFIX_SEGMENTS = 3;
export const MAX_HOSTS = 20;
/** A lowercase host name without a port (`www.example.com`). */
export const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
/** A BCP-47 language tag (`en`, `pt-BR`, `zh-Hant`). */
const LANGUAGE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** What a person typed as the prefix, as the server wants it: a leading `/`, no trailing one; '' stays ''. */
export function normalizePrefix(text: string): string {
  const trimmed = text.trim().replace(/\/+$/, '');
  if (trimmed === '') return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export type PrefixProblem = 'format' | 'segments' | 'reserved';

/** Why a prefix is refused (null when it is fine, or empty: the server's root). */
export function prefixProblem(text: string): PrefixProblem | null {
  const prefix = normalizePrefix(text);
  if (prefix === '') return null;
  const parts = prefix.split('/').slice(1).map(part => `/${part}`);
  if (parts.length > MAX_PREFIX_SEGMENTS) return 'segments';
  if (!parts.every(part => SEGMENT.test(part))) return 'format';
  if (RESERVED_PREFIXES.includes(parts[0].slice(1))) return 'reserved';
  return null;
}

/** The host names of a text separated by commas, spaces or lines: lowercased, without empty entries or repeats. */
export function parseHosts(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[\s,;]+/)) {
    const host = part.trim().toLowerCase();
    if (host && !out.includes(host)) out.push(host);
  }
  return out;
}

export type HostsProblem = 'format' | 'count';

export function hostsProblem(text: string): HostsProblem | null {
  const hosts = parseHosts(text);
  if (hosts.length > MAX_HOSTS) return 'count';
  return hosts.every(host => host.length <= 253 && HOST.test(host)) ? null : 'format';
}

export const validLanguage = (text: string) => LANGUAGE.test(text.trim());

/** Where a site answers, for its card: its url, else its prefix, else null (the server's root). */
export function siteAddress(site: Pick<Site, 'url' | 'pathPrefix'>): string | null {
  if (site.url && site.url !== '/') return site.url;
  return site.pathPrefix || null;
}
