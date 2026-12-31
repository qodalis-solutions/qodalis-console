import { json } from '@qodalis/console-kit/testing';
import type { Automation, Recipe, SiteAction } from '../actionsApi';

type Answer = Response | undefined;

export const recipe = (id: string, extra: Partial<Recipe> = {}): Recipe => ({
  id, label: `Recipe ${id}`, description: `Does ${id}`, icon: 'flows', for: ['button', 'form'], needs: [], fields: [], ...extra,
});

export const RECIPES: Recipe[] = [
  recipe('email-me', { label: 'Email me', description: 'Sends an email', fields: [{ name: 'to', label: 'To', type: 'email', required: true }, { name: 'subject', label: 'Subject', type: 'text', required: false, default: 'A button was pressed' }] }),
  recipe('notify-me', { label: 'Notify me', description: 'A notification' }),
  recipe('run-flow', { label: 'Run one of my flows', description: 'Runs a flow', fields: [{ name: 'flow', label: 'Flow', type: 'flow', required: true }] }),
  recipe('create-task', { label: 'Create a task', description: 'Adds a task', needs: [{ plugin: 'tasks', installed: false, hint: 'Tasks is not installed' }], fields: [{ name: 'title', label: 'Title', type: 'text', required: true }] }),
];

export const action = (id: string, extra: Partial<SiteAction> = {}): SiteAction => ({ id, name: `Action ${id}`, enabled: true, flowId: 'f1', flow: { id: 'f1', name: 'flow-1', title: 'Email sales' }, recipe: { id: 'email-me', params: { to: 'a@b.co' } }, stats: {}, ...extra });

export const automation = (id: string, extra: Partial<Automation> = {}): Automation => ({
  id, kind: 'action', enabled: true, flow: { id: 'f1', name: 'flow-1', title: 'Email sales' }, recipe: { id: 'email-me', params: { to: 'a@b.co' } },
  when: { kind: 'action', label: 'Request a callback on Pricing is pressed', actionId: 'a1', pageId: 'p1', pageTitle: 'Pricing' }, then: { text: 'email a@b.co' },
  usedBy: [{ pageId: 'p1', pageTitle: 'Pricing', blockId: 'hero1' }], stats: { last7Days: 3, lastAt: '2026-12-30T10:00:00Z', lastRun: { id: 'r1', status: 'completed' } }, editable: 'recipe', ...extra,
});

export interface ActionsFake {
  recipes?: Recipe[];
  actions?: SiteAction[];
  automations?: Automation[];
  /** What `from-recipe` answers (default: a link to a new action `a-new`). */
  fromRecipe?: (body: Record<string, unknown>) => Response;
  /** What `DELETE /actions/{id}` answers (default: 204). */
  deleteAnswer?: () => Response;
  /** What `PUT /automations/{key}/recipe` answers (default: the recipe with the new params). */
  putRecipe?: (key: string, body: Record<string, unknown>) => Response;
  /** `GET /sites/{id}/automations` answers 403 (no access at all). */
  automationsForbidden?: boolean;
  usage?: Record<string, Array<{ pageId: string; pageTitle: string; blockId: string }>>;
  testAnswer?: { runId: string; status: string; error?: string };
  calls?: Array<{ method: string; route: string; body?: unknown }>;
}

/** The `override` of the fake site server for the action routes (recipes, from-recipe, actions, automations, test, usage). */
export function actionsOverride(fake: ActionsFake) {
  const log = (method: string, route: string, body: unknown) => fake.calls?.push({ method, route, body });
  return (method: string, route: string, body: unknown, query: URLSearchParams): Answer => {
    let m: RegExpMatchArray | null;
    if (route === '/action-recipes' && method === 'GET') return json({ items: fake.recipes ?? RECIPES });
    if (/^\/sites\/[^/]+\/actions\/from-recipe$/.test(route) && method === 'POST') {
      log(method, route, body);
      return fake.fromRecipe ? fake.fromRecipe((body ?? {}) as Record<string, unknown>) : json({ action: action('a-new'), flow: { id: 'f9', name: 'flow-9' }, link: { type: 'action', actionId: 'a-new' } }, 201);
    }
    if ((m = route.match(/^\/sites\/[^/]+\/actions\/([^/]+)\/(test|usage|recipe|enabled)$/))) {
      log(method, route, body);
      if (m[2] === 'test') return json(fake.testAnswer ?? { runId: 'r9', status: 'completed' });
      if (m[2] === 'usage') return json({ pages: fake.usage?.[m[1]] ?? [] });
      if (m[2] === 'recipe') return json(action(m[1]));
      return json(action(m[1], { enabled: (body as { enabled: boolean }).enabled }));
    }
    if ((m = route.match(/^\/sites\/[^/]+\/actions\/([^/]+)$/))) {
      log(method, route, body);
      if (method === 'DELETE') return fake.deleteAnswer ? fake.deleteAnswer() : new Response(null, { status: 204 });
      const found = (fake.actions ?? []).find(a => a.id === m![1]);
      if (!found) return json({ error: 'not found', code: 'not_found' }, 404);
      return json(method === 'PUT' ? { ...found, ...(body as object) } : found);
    }
    if ((m = route.match(/^\/sites\/[^/]+\/automations\/([^/]+)\/recipe$/)) && method === 'PUT') {
      log(method, route, body);
      return fake.putRecipe ? fake.putRecipe(decodeURIComponent(m[1]), (body ?? {}) as Record<string, unknown>) : json({ flow: { id: 'f1', name: 'flow-1' }, recipe: { id: 'email-me', params: (body as { params: object }).params } });
    }
    if ((m = route.match(/^\/sites\/[^/]+\/automations\/([^/]+)$/)) && method === 'DELETE') {
      log(method, route, body);
      return new Response(null, { status: 204 });
    }
    if (/^\/sites\/[^/]+\/automations$/.test(route) && method === 'GET') {
      if (fake.automationsForbidden) return json({ error: 'forbidden', code: 'forbidden' }, 403);
      let list = fake.automations ?? [];
      if (query.get('formId')) list = list.filter(a => a.when.formId === query.get('formId'));
      const size = Number(query.get('size') ?? 20);
      const page = Number(query.get('page') ?? 1);
      return json({ items: list.slice((page - 1) * size, page * size), total: list.length });
    }
    return undefined;
  };
}
