import type { Site } from './api';

/** The prefix a person typed, as the server wants it (`blog` and `/blog/` are `/blog`). */
import { HOST, MAX_HOSTS, normalizePrefix, prefixProblem, type PrefixProblem } from './sitesView';
export { normalizePrefix };

/** Where the site is served, in the three ways the address control offers. */
export type Placement = 'path' | 'root' | 'domain';

export interface AddressValue {
  placement: Placement;
  /** The path of the choice "under a path" and "own domain", with its leading `/` ('' for none). */
  pathPrefix: string;
  /** One host name per row as the person sees it (Unicode names readable, blank rows allowed while editing): the choice "own domain". */
  hosts: string[];
}

/** The placement an existing address is: hosts → own domain; a prefix → path; neither → root. */
export function placementOf(site: Pick<Site, 'pathPrefix' | 'hosts'>): Placement {
  return site.hosts.length > 0 ? 'domain' : site.pathPrefix ? 'path' : 'root';
}

export const valueOf = (site: Pick<Site, 'pathPrefix' | 'hosts'>): AddressValue => ({ placement: placementOf(site), pathPrefix: site.pathPrefix, hosts: site.hosts.map(readableHost) });

/** What is sent to the server for a value: root has no path and no hosts; a path has no hosts; a domain has both. */
export function addressBody(value: AddressValue): { pathPrefix: string; hosts: string[] } {
  if (value.placement === 'root') return { pathPrefix: '', hosts: [] };
  if (value.placement === 'path') return { pathPrefix: normalizePrefix(value.pathPrefix), hosts: [] };
  return { pathPrefix: normalizePrefix(value.pathPrefix), hosts: cleanHosts(value.hosts) };
}

/** The host names of the rows as the server wants them: ASCII (punycode), lower case, no blanks, no repeats. */
export function cleanHosts(rows: string[]): string[] {
  const out: string[] = [];
  for (const row of rows) {
    const host = asciiHost(row);
    if (host && !out.includes(host)) out.push(host);
  }
  return out;
}

export const sameAddress = (a: { pathPrefix: string; hosts: string[] }, b: { pathPrefix: string; hosts: string[] }) => a.pathPrefix === b.pathPrefix && a.hosts.join('\n') === b.hosts.join('\n');

/** A host name as a person reads it: an IDN (`xn--…`) in its Unicode form; the name itself when it cannot be converted. */
export function readableHost(host: string): string {
  if (!host.includes('xn--')) return host;
  try {
    return new URL(`http://${host}`).hostname === host ? decodePunycode(host) : host;
  } catch {
    return host;
  }
}

/** What a person types as a host: Unicode or ASCII; the server wants the ASCII (punycode) form. */
export function asciiHost(text: string): string {
  const host = text.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '');
  if (!host) return '';
  if ([...host].every(ch => ch.charCodeAt(0) < 128)) return host;
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return host;
  }
}

function decodePunycode(host: string): string {
  return host.split('.').map(label => (label.startsWith('xn--') ? punyDecode(label.slice(4)) : label)).join('.');
}

/** RFC 3492 decoding of one label (without the `xn--` prefix); the label itself when it is not valid. */
function punyDecode(input: string): string {
  const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
  const out: number[] = [];
  let basic = input.lastIndexOf('-');
  if (basic < 0) basic = 0;
  for (let j = 0; j < basic; j++) out.push(input.charCodeAt(j));
  let n = 128, bias = 72, i = 0;
  const digit = (c: number) => (c >= 48 && c < 58 ? c - 22 : c >= 65 && c < 91 ? c - 65 : c >= 97 && c < 123 ? c - 97 : base);
  const adapt = (delta: number, points: number, first: boolean) => {
    let k = 0;
    delta = first ? Math.floor(delta / damp) : delta >> 1;
    delta += Math.floor(delta / points);
    for (; delta > ((base - tMin) * tMax) >> 1; k += base) delta = Math.floor(delta / (base - tMin));
    return Math.floor(k + ((base - tMin + 1) * delta) / (delta + skew));
  };
  for (let index = basic > 0 ? basic + 1 : 0; index < input.length; ) {
    const oldi = i;
    for (let w = 1, k = base; ; k += base) {
      if (index >= input.length) return input;
      const d = digit(input.charCodeAt(index++));
      if (d >= base) return input;
      i += d * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (d < t) break;
      w *= base - t;
    }
    const len = out.length + 1;
    bias = adapt(i - oldi, len, oldi === 0);
    n += Math.floor(i / len);
    i %= len;
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}

/** Every address the site is served at: its own domains (https) with the path, else this server's origin with the path. */
export function siteAddresses(site: Pick<Site, 'pathPrefix' | 'hosts'>, origin: string): string[] {
  const path = site.pathPrefix || '/';
  return site.hosts.length > 0 ? site.hosts.map(h => `${hostOrigin(h, origin)}${path}`) : [`${origin}${path}`];
}

/**
 * An own domain with the scheme and the port the Console itself is reached on: the same server answers both, and the server does not say which
 * scheme and port the outside world uses. `https` is never assumed (without an origin the address is scheme-relative).
 */
export function hostOrigin(host: string, origin: string): string {
  try {
    const url = new URL(origin);
    return `${url.protocol}//${host}${url.port ? `:${url.port}` : ''}`;
  } catch {
    return `//${host}`;
  }
}

/** Whether the address the Console shows for a site is a guess from its own address: the site has a domain and no public address set. */
export const addressGuessed = (site: Pick<Site, 'hosts' | 'baseUrl'>): boolean => site.hosts.length > 0 && !site.baseUrl;

/** Whether a stored public address (`baseUrl`) is not on one of the site's own domains: its links, the sitemap and Visit site would point elsewhere. False without a domain or without a public address. */
export function publicOffDomain(baseUrl: string, hosts: string[]): boolean {
  if (!baseUrl.trim() || hosts.length === 0) return false;
  const own = hosts.map(h => asciiHost(h));
  return !own.includes(asciiHost(baseUrl));
}

/** The public address to offer when the stored one is off the domains: the same guess the header shows (the first domain with the scheme and port of this Console) and the path. */
export const suggestedPublic = (hosts: string[], pathPrefix: string, origin: string): string => `${hostOrigin(asciiHost(hosts[0] ?? ''), origin)}${pathPrefix.replace(/\/+$/, '')}`;

/** The public address (sitemap and canonical links): the set one, else derived: the first own domain with the scheme and port of this Console, else this server's origin and the path. */
export function publicBase(site: Pick<Site, 'pathPrefix' | 'hosts' | 'baseUrl'>, origin: string): string {
  if (site.baseUrl) return site.baseUrl;
  return `${site.hosts.length > 0 ? hostOrigin(site.hosts[0], origin) : origin}${site.pathPrefix}`;
}

/** The address a person opens to see the site: the public address, then `/` for the home. */
export function visitUrl(site: Pick<Site, 'pathPrefix' | 'hosts' | 'baseUrl'>, origin: string): string {
  return `${publicBase(site, origin)}/`.replace(/\/\/$/, '/');
}

/** An address as people read it: no trailing slash, except for the root of a server (`http://host/`). */
export function tidyAddress(url: string): string {
  const path = url.replace(/^[a-z]+:\/\/[^/]*/i, '');
  return path.length > 1 ? url.replace(/\/+$/, '') : url;
}

/** The address of a page of the site (the home page is the address of the site). */
export function pageHref(site: Pick<Site, 'pathPrefix' | 'hosts' | 'baseUrl'>, path: string, origin: string): string {
  const base = publicBase(site, origin);
  return path === '/' ? `${base}/` : `${base}${path}`;
}

export type SiteState = 'live' | 'never' | 'changes' | 'waiting';

/** Live (published, nothing changed since), never published, published with pages changed since, or live but out of date (the server says a rebuild is needed though no page changed). */
export function siteState(site: Pick<Site, 'activeVersionId' | 'rebuildNeeded'>, changedPages: number): SiteState {
  if (site.activeVersionId === null) return 'never';
  if (changedPages > 0) return 'changes';
  return site.rebuildNeeded === true ? 'waiting' : 'live';
}

export interface LocalProblems {
  /** `required`: the choice "under a path" has no path. */
  prefix: PrefixProblem | 'required' | null;
  /** One entry per row: `format` for a row that is not a host name; blank rows are not problems unless none is filled. */
  hosts: Array<'format' | null>;
  /** The choice "own domain" without any host name, or with more than the server takes. */
  hostsList: 'required' | 'count' | null;
  any: boolean;
}

/** The problems the Console finds without asking the server (the server's own check follows). */
export function localProblems(value: AddressValue): LocalProblems {
  const path = value.placement !== 'root';
  const prefix = !path ? null : value.placement === 'path' && normalizePrefix(value.pathPrefix) === '' ? ('required' as const) : prefixProblem(value.pathPrefix);
  const domain = value.placement === 'domain';
  const hosts = domain ? value.hosts.map(row => { const h = asciiHost(row); return h === '' || (h.length <= 253 && HOST.test(h)) ? null : ('format' as const); }) : [];
  const cleaned = domain ? cleanHosts(value.hosts) : [];
  const hostsList = !domain ? null : cleaned.length === 0 ? ('required' as const) : cleaned.length > MAX_HOSTS ? ('count' as const) : null;
  return { prefix, hosts, hostsList, any: prefix !== null || hosts.some(Boolean) || hostsList !== null };
}
