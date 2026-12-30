import type { NavId } from './siteNav';

/** A build warning the Overview can say in plain words: the message (a key of `overview.warn.*`) and the section that fixes it. */
export interface KnownWarning {
  key: 'site.overview.warn.noBaseUrl' | 'site.overview.warn.badBaseUrl' | 'site.overview.warn.brokenLink';
  action: { label: 'site.overview.warn.setAddress' | 'site.overview.warn.openPages'; target: NavId };
}

/** What a warning text of the site engine means, or null for one that stays as it is (the engine's texts are plain English lines). */
export function knownWarning(text: string): KnownWarning | null {
  if (/^The site has no baseUrl\b/.test(text)) return { key: 'site.overview.warn.noBaseUrl', action: { label: 'site.overview.warn.setAddress', target: 'address' } };
  if (/^The site's baseUrl is not an absolute http\(s\) address/.test(text)) return { key: 'site.overview.warn.badBaseUrl', action: { label: 'site.overview.warn.setAddress', target: 'address' } };
  if (/\bnot in the site\b/.test(text) && /\b(links?|goes|left out)\b/.test(text)) return { key: 'site.overview.warn.brokenLink', action: { label: 'site.overview.warn.openPages', target: 'pages' } };
  return null;
}
