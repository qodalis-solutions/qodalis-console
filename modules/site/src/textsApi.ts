import { fetchAllPages, type ExtensionApi } from '@qodalis/console-kit';
import { API, enc, qs, type Paged } from './api';

/** A named text of a site (`GET /sites/{id}/texts`): any text field can show it (`{ bind: { text: name } }`). */
export interface SiteText {
  name: string;
  value: string;
  /** Where it is shown: a page, or a shared part (absent on an older server). */
  usedBy?: Array<{ pageId?: string; pageTitle?: string; partId?: string; partName?: string }>;
}

/** What `PUT /sites/{id}/texts/{name}` answers: `rebuilt` says the live site was built again because a published page shows the text; `live: false` with `reason: 'publish_needed'` says visitors see it after the next publish. */
export interface SiteTextSaved extends SiteText {
  changed: boolean;
  rebuilt: boolean;
  live?: boolean;
  reason?: string;
}

export const getTexts = (api: ExtensionApi, siteId: string, q: { page?: number; size?: number } = {}) =>
  api.get<Paged<SiteText>>(`${API}/sites/${enc(siteId)}/texts${qs({ page: q.page, size: q.size })}`);
export const setText = (api: ExtensionApi, siteId: string, name: string, value: string) =>
  api.put<SiteTextSaved>(`${API}/sites/${enc(siteId)}/texts/${enc(name)}`, { value });
/** `force`: a text that is still shown is removed too, and the blocks that showed it keep its last value as their own words. */
export const deleteText = (api: ExtensionApi, siteId: string, name: string, force = false) => api.del<void>(`${API}/sites/${enc(siteId)}/texts/${enc(name)}${force ? '?force=1' : ''}`);

/** The places a text is shown, as words: page titles and shared part names. */
export const usedByNames = (text: Pick<SiteText, 'usedBy'>): string[] => (text.usedBy ?? []).map(u => u.pageTitle ?? u.partName ?? '').filter(Boolean);
/** Every text of the site (at most 100). */
export const getAllTexts = (api: ExtensionApi, siteId: string) => fetchAllPages(q => getTexts(api, siteId, q));
