import type { ThemeManifest } from '@qodalis/site-engine';
import type { ThemeCheck, ThemeItem, ThemeSource } from './themesApi';

const PART = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/;

/** Compares two versions as the server does (numbers first, a pre-release is lower than its release): negative when `a` is older. Text that is not a version compares as equal. */
export function compareVersions(a: string, b: string): number {
  const x = PART.exec(a);
  const y = PART.exec(b);
  if (!x || !y) return 0;
  for (let i = 1; i <= 3; i++) {
    const d = Number(x[i]) - Number(y[i]);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  if (x[4] === y[4]) return 0;
  if (!x[4]) return 1;
  if (!y[4]) return -1;
  return x[4] < y[4] ? -1 : 1;
}

/** What installing a checked package needs the person to confirm: replacing an installed id, and going down in version. */
export function installNeeds(check: ThemeCheck | null): { replace: boolean; downgrade: boolean } {
  if (!check?.ok || !check.replaces || !check.manifest) return { replace: false, downgrade: false };
  return { replace: true, downgrade: compareVersions(check.manifest.version, check.replaces.version) < 0 };
}

/** Whether the install button may be pressed: a valid package, and each confirmation it needs given. */
export function canInstall(check: ThemeCheck | null, confirmed: { replace: boolean; downgrade: boolean }): boolean {
  if (!check?.ok) return false;
  const needs = installNeeds(check);
  return (!needs.replace || confirmed.replace) && (!needs.downgrade || confirmed.downgrade);
}

export const sourceKey = (source: ThemeSource): `site.themes.source.${ThemeSource}` => `site.themes.source.${source}`;

/** How a theme's script is handled by this server: no script, the server runs it, or the server's `themeScripts` setting keeps it off. */
export const scriptState = (theme: Pick<ThemeItem, 'hasScripts' | 'scriptsActive'>): 'none' | 'run' | 'off' => (!theme.hasScripts ? 'none' : theme.scriptsActive ? 'run' : 'off');

const HEX = /^#[0-9a-fA-F]{6}$/;
export interface SchemeDot {
  id: string;
  name: string;
  background: string | null;
  primary: string | null;
  /** The scheme the theme looks like when none is named (its own colours): the one the server uses when the site names no scheme. */
  isDefault: boolean;
}
/**
 * The dots of a theme's colour schemes, each scheme once. The theme's own colours are its default look: when a scheme has exactly those colours it is the default scheme (marked, and
 * chosen by naming none); otherwise a "Default" entry stands for the theme's own colours.
 */
export function schemeDots(manifest: Pick<ThemeManifest, 'tokens' | 'schemes'>): SchemeDot[] {
  const base = (manifest.tokens?.colors ?? {}) as unknown as Record<string, string | undefined>;
  const pick = (c: Record<string, string | undefined> | undefined, key: string) => {
    const v = c?.[key] ?? base[key];
    return v && HEX.test(v) ? v : null;
  };
  const merged = (c: Record<string, string | undefined> | undefined) => JSON.stringify(Object.keys({ ...base, ...(c ?? {}) }).sort().map(k => [k, (c?.[k] ?? base[k] ?? '').toLowerCase()]));
  const own = merged(undefined);
  const schemes = (manifest.schemes ?? []).map(s => {
    const colors = s.tokens?.colors as Record<string, string | undefined> | undefined;
    return { id: s.id, name: s.name, background: pick(colors, 'background'), primary: pick(colors, 'primary'), isDefault: merged(colors) === own };
  });
  // Only the first scheme that looks like the default is the default one
  const first = schemes.findIndex(x => x.isDefault);
  const dots = schemes.map((x, i) => ({ ...x, isDefault: i === first }));
  return first >= 0 ? dots : [{ id: 'default', name: '', background: pick(undefined, 'background'), primary: pick(undefined, 'primary'), isDefault: true }, ...dots];
}

export function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** A theme page's id as a name to show (`about-us` → `About us`): the package lists only the ids of its pages. */
export const humanPageName = (id: string): string => {
  const text = id.replace(/[-_]+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : id;
};

/** Who vouches for an installed store theme's scripts: the Plugin store's review, an administrator's trust, an administrator's refusal, or nobody (sandboxed). Tolerant of fields an older server does not send. */
export type ScriptTrust = 'reviewed' | 'admin' | 'denied' | 'sandboxed';
export function scriptTrust(theme: Pick<ThemeItem, 'trusted' | 'trust'>): ScriptTrust {
  const trust = theme.trust;
  const givenBy = trust?.givenBy ?? null;
  if (theme.trusted) return givenBy === 'store' ? 'reviewed' : 'admin';
  return givenBy === 'admin' ? 'denied' : 'sandboxed';
}

/** When the Plugin store's review was last unclear, and when the server will withdraw the trust (7 days on); null unless a trusted store review is unconfirmed and the date reads. */
export function unconfirmedReview(theme: Pick<ThemeItem, 'trusted' | 'trust'>): { since: Date; until: Date } | null {
  if (!theme.trusted || theme.trust?.givenBy !== 'store' || !theme.trust.unconfirmedSince) return null;
  const since = new Date(theme.trust.unconfirmedSince);
  if (Number.isNaN(since.getTime())) return null;
  return { since, until: new Date(since.getTime() + 7 * 24 * 60 * 60 * 1000) };
}

/** The Plugin store took its review back: only when the record says when (`withdrawnAt` is a date); nothing else is guessed from `givenBy`. */
export const storeWithdrew = (theme: Pick<ThemeItem, 'trust'>): boolean => !!theme.trust?.withdrawnAt && !Number.isNaN(new Date(theme.trust.withdrawnAt).getTime());

/** The store said its scripts are reviewed, but this server does not trust them (the store is not reached over https), and the store did not withdraw anything. */
export const reviewedNotTrusted = (theme: Pick<ThemeItem, 'trusted' | 'trust'>): boolean => !theme.trusted && theme.trust?.storeReviewed === true && !storeWithdrew(theme);

/** A cover is shown only from an https address (the store's own pictures), or from http on this machine (a store on localhost); no referrer is sent. */
export function safeCover(address: string | null | undefined): string | null {
  if (!address) return null;
  try {
    const url = new URL(address);
    if (url.protocol === 'https:') return address;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? address : null;
  } catch {
    return null;
  }
}
