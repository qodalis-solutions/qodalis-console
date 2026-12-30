import { ApiError, type ExtensionApi } from '@qodalis/console-kit';
import { enc, qs, type Paged } from './api';
import type { FlowDefinitionBody, SiteFlow, StepEntry } from './flowsView';

/** The flows plugin's API (`/api/v1/qd/flows`), used only when the server has the plugin: the step catalogue answers 404 without it. */
export const FLOWS_API = '/api/v1/qd/flows';

export const getFlowSteps = (api: ExtensionApi) => api.get<StepEntry[]>(`${FLOWS_API}/steps`);

/** The flows of a site (`GET /flows?scope=site:<id>`), paged. */
export const getSiteFlows = (api: ExtensionApi, siteId: string, p: { page?: number; size?: number; q?: string } = {}) =>
  api.get<Paged<SiteFlow>>(`${FLOWS_API}${qs({ scope: `site:${siteId}`, page: p.page, size: p.size, q: p.q })}`);

export interface CreateFlowInput {
  name: string;
  title: string;
  description?: string;
  definition: FlowDefinitionBody;
}

/** Creates the flow as a draft (not published, not enabled). */
export const createFlow = (api: ExtensionApi, input: CreateFlowInput) => api.post<SiteFlow>(FLOWS_API, input);

export const setFlowEnabled = (api: ExtensionApi, id: string, enabled: boolean) => api.post<SiteFlow>(`${FLOWS_API}/${enc(id)}/${enabled ? 'enable' : 'disable'}`, {});

/** What the server has of the flows plugin: its step catalogue (`ready`), no plugin (404: `missing`), a plugin the viewer may not use (403: `noAccess`), or no answer (`unknown`: nothing is offered). */
export type FlowsState = { state: 'ready'; steps: StepEntry[] } | { state: 'missing' | 'noAccess' | 'unknown' };

export async function probeFlows(api: ExtensionApi): Promise<FlowsState> {
  try {
    const steps = await getFlowSteps(api);
    return Array.isArray(steps) ? { state: 'ready', steps } : { state: 'unknown' };
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.status === 404) return { state: 'missing' };
      if (err.status === 403) return { state: 'noAccess' };
    }
    return { state: 'unknown' };
  }
}

/** Deletes a flow of the flows plugin (a recipe-made flow of a form that is removed). */
export const deleteFlow = (api: ExtensionApi, id: string) => api.del<void>(`${FLOWS_API}/${enc(id)}`);
