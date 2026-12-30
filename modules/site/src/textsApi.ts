import { fetchAllPages, type ExtensionApi } from '@qodalis/console-kit';
import { API, enc, qs, type Paged } from './api';

/** A named text of a site (`GET /sites/{id}/texts`): any text field can show it (`{ bind: { text: name } }`). */
export interface SiteText {
  name: string;
  value: string;
}

/** What `PUT /sites/{id}/texts/{name}` answers: `rebuilt` says the live site was built again because a published page shows the text. */
export interface SiteTextSaved extends SiteText {
  changed: boolean;
  rebuilt: boolean;
}

export const getTexts = (api: ExtensionApi, siteId: string, q: { page?: number; size?: number } = {}) =>
  api.get<Paged<SiteText>>(`${API}/sites/${enc(siteId)}/texts${qs({ page: q.page, size: q.size })}`);
export const setText = (api: ExtensionApi, siteId: string, name: string, value: string) =>
  api.put<SiteTextSaved>(`${API}/sites/${enc(siteId)}/texts/${enc(name)}`, { value });
export const deleteText = (api: ExtensionApi, siteId: string, name: string) => api.del<void>(`${API}/sites/${enc(siteId)}/texts/${enc(name)}`);
/** Every text of the site (at most 100). */
export const getAllTexts = (api: ExtensionApi, siteId: string) => fetchAllPages(q => getTexts(api, siteId, q));
