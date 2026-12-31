import type { ExtensionApi } from '@qodalis/console-kit';
import { API, enc, qs, type Paged } from './api';
import { FLOWS_API } from './flowsApi';
import type { SiteFlow } from './flowsView';

/**
 * Every call of "buttons that start a flow" (contract: "The routes behind it" in the site builder design). Nothing else of the module talks to these routes, so a test mocks this file.
 */

export type RecipeFieldType = 'text' | 'email' | 'textarea' | 'url' | 'select' | 'flow' | 'project' | 'table' | 'mapping';
export interface RecipeField {
  name: string;
  label: string;
  type: RecipeFieldType;
  required: boolean;
  default?: unknown;
  options?: Array<{ value: string; label: string }>;
  help?: string;
}
/** What a recipe needs from the server: a plugin installed, a permission held. */
export interface RecipeNeed {
  plugin: string;
  installed: boolean;
  permission?: string;
  allowed?: boolean;
  hint?: string;
}
export interface Recipe {
  id: string;
  label: string;
  description: string;
  icon?: string;
  for: Array<'button' | 'form' | 'event'>;
  /** An event recipe (`for` has `event`) may name the event it listens to. */
  when?: { event: string };
  needs: RecipeNeed[];
  fields: RecipeField[];
}
export const getRecipes = (api: ExtensionApi) => api.get<{ items: Recipe[] }>(`${API}/action-recipes`);

/** `event`: made for an event of the site (the server builds the filter from the recipe and the ids); `formId` only for the entry-approved recipe. */
export type ActionTarget = { kind: 'button'; pageId: string; blockId: string; field: string } | { kind: 'form'; formId: string } | { kind: 'event'; event?: string; formId?: string };
export type ActionSuccess = { type: 'message'; text: string } | { type: 'page'; pageId: string };
export interface FromRecipeInput {
  recipe: string;
  params: Record<string, unknown>;
  target: ActionTarget;
  confirm?: string;
  success?: ActionSuccess;
  failure?: string;
  name?: string;
}
export type ActionLinkValue = { type: 'action'; actionId: string; values?: Record<string, unknown> };
export interface FromRecipeAnswer {
  action?: SiteAction;
  flow: { id: string; name: string };
  link?: ActionLinkValue;
}
export const createFromRecipe = (api: ExtensionApi, siteId: string, body: FromRecipeInput) => api.post<FromRecipeAnswer>(`${API}/sites/${enc(siteId)}/actions/from-recipe`, body);

/** An action of the site (the part of the contract the Console shows). */
export interface SiteAction {
  id: string;
  name: string;
  flowId?: string;
  enabled: boolean;
  confirm?: string;
  success?: ActionSuccess;
  failure?: string;
  /** The names a visitor may send with the button (from the button's `data-*` or the row of a data list). */
  fields?: Array<{ name: string; type?: string; maxLength?: number }>;
  /** `masked`: the person may not read flows, so the server sends no values (`params` is empty): never show or save them. */
  recipe?: { id: string; params: Record<string, unknown>; masked?: boolean } | null;
  flow?: { id: string; name: string; title?: string } | null;
  stats?: { total?: number; lastAt?: string | null; lastPressedAt?: string | null; lastRefusedAt?: string | null; lastRefusedReason?: string | null; /** Presses refused (too fast, over a limit, robot check, wrong origin) and the last one. */ refused?: number; lastRefused?: { at: string; reason: string } | null; lastRun?: AutomationRun | null };
  lastRun?: AutomationRun | null;
}
export interface AutomationRun { id: string; status: string; error?: string | null; startedAt?: string }
export const getAction = (api: ExtensionApi, siteId: string, actionId: string) => api.get<SiteAction>(`${API}/sites/${enc(siteId)}/actions/${enc(actionId)}`);
export const putAction = (api: ExtensionApi, siteId: string, actionId: string, body: Partial<SiteAction>) => api.put<SiteAction>(`${API}/sites/${enc(siteId)}/actions/${enc(actionId)}`, body);
/** Edits what a recipe-made row does, in place, for a button, a form or an event recipe (`key`: `action:<id>` or `flow:<id>`); 409 `recipe_detached` once its flow was changed in the flow editor. */
export const updateAutomationRecipe = (api: ExtensionApi, siteId: string, key: string, params: Record<string, unknown>) => api.put<{ flow: { id: string; name: string }; recipe: { id: string; params: Record<string, unknown> } }>(`${API}/sites/${enc(siteId)}/automations/${enc(key)}/recipe`, { params });
export const setActionEnabled = (api: ExtensionApi, siteId: string, actionId: string, enabled: boolean) => api.put<SiteAction>(`${API}/sites/${enc(siteId)}/actions/${enc(actionId)}/enabled`, { enabled });
export const testAction = (api: ExtensionApi, siteId: string, actionId: string) => api.post<{ runId: string; status: string; error?: string | null }>(`${API}/sites/${enc(siteId)}/actions/${enc(actionId)}/test`, {});
export const testFormFlow = (api: ExtensionApi, siteId: string, formId: string, flowId: string) => api.post<{ runId: string; status: string; error?: string | null }>(`${API}/sites/${enc(siteId)}/forms/${enc(formId)}/flows/${enc(flowId)}/test`, {});
export interface ActionUsage { pages: Array<{ pageId: string; pageTitle: string; blockId: string }>; total?: number }
export const getActionUsage = (api: ExtensionApi, siteId: string, actionId: string) => api.get<ActionUsage>(`${API}/sites/${enc(siteId)}/actions/${enc(actionId)}/usage`);
/** The server removes the flow a recipe made by itself and switches off other site flows that listen to the action: 403 when the person may not (nothing changed), 409 `in_use` while a page still has a button for it. */
export const deleteAction = (api: ExtensionApi, siteId: string, actionId: string) => api.del<void>(`${API}/sites/${enc(siteId)}/actions/${enc(actionId)}`);

/** One row of the Flows tab: something the site does, as a sentence. */
export interface Automation {
  id: string;
  kind: 'action' | 'form' | 'event' | 'schedule';
  enabled: boolean;
  flow: { id: string; name: string; title?: string };
  recipe: { id: string; params: Record<string, unknown>; masked?: boolean } | null;
  when: { kind: string; label: string; pageId?: string; pageTitle?: string; formId?: string; formName?: string; actionId?: string; event?: string; schedule?: string };
  then: { text: string };
  usedBy: Array<{ pageId: string; pageTitle: string; blockId: string }>;
  stats: { last7Days: number; lastAt: string | null; lastRun: AutomationRun | null; refused?: number; lastRefused?: { at: string; reason: string } | null };
  editable: 'recipe' | 'flow';
}
export const getAutomations = (api: ExtensionApi, siteId: string, p: { page?: number; size?: number; formId?: string } = {}) =>
  api.get<Paged<Automation>>(`${API}/sites/${enc(siteId)}/automations${qs({ page: p.page, size: p.size, formId: p.formId })}`);

/** Every flow the person may pick for "Run one of my flows" (the flows plugin's own list). */
export const getFlowsToPick = (api: ExtensionApi, p: { page?: number; size?: number; q?: string } = {}) => api.get<Paged<SiteFlow>>(`${FLOWS_API}${qs({ page: p.page, size: p.size, q: p.q })}`);

/** Removes what an automation row is: `action:<actionId>` (the action, and with a recipe-made flow its flow) or `flow:<flowId>` (a recipe-made flow of this site). */
export const automationKey = (a: Pick<Automation, 'kind' | 'when' | 'flow'>) => (a.kind === 'action' && a.when.actionId ? `action:${a.when.actionId}` : `flow:${a.flow.id}`);
export const deleteAutomation = (api: ExtensionApi, siteId: string, key: string) => api.del<void>(`${API}/sites/${enc(siteId)}/automations/${enc(key)}`);
