import type { FlowDefinition } from './types';

const EVENT = /^[a-z][a-z0-9_-]{0,39}:[a-z][a-z0-9_-]{0,59}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_TITLE = 120;

/** What an embedding page may ask for in the address of a new flow. */
export interface Prefill {
  definition: FlowDefinition & { scope?: { plugin: string; id: string } };
  title?: string;
}

const quoted = (value: string) => `'${value}'`;

/**
 * A new flow started by another page of the Console (`/new?embed=1&trigger=event&event=site:action-pressed&site=<id>&action=<id>`): its first node is an event trigger. Only values the editor would
 * accept by hand are taken (an event name of the form `plugin:event`, plain ids, a short title); anything else gives `null`, and the flow starts blank. The filter is built here from the ids, never
 * taken from the address, so an address cannot write an expression. `site` also scopes the flow to that site; `action` and `form` narrow the filter to one button action or one form.
 */
export function prefillFromQuery(params: URLSearchParams): Prefill | null {
  if (params.get('trigger') !== 'event') return null;
  const event = params.get('event') ?? '';
  if (!EVENT.test(event)) return null;
  const ids = (['site', 'action', 'form'] as const).map(key => [key, params.get(key)] as const);
  if (ids.some(([, value]) => value !== null && !ID.test(value))) return null;
  const id = (key: string) => ids.find(([k]) => k === key)?.[1] ?? null;
  const site = id('site');
  const clauses = [
    ...(site ? [`data.siteId == ${quoted(site)}`] : []),
    ...(id('action') ? [`data.actionId == ${quoted(id('action')!)}`] : []),
    ...(id('form') ? [`data.formId == ${quoted(id('form')!)}`] : []),
  ];
  const title = (params.get('title') ?? '').trim();
  return {
    definition: {
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.event', config: { event, ...(clauses.length > 0 ? { filter: clauses.join(' && ') } : {}) } },
        { id: 'done', type: 'control.end', config: {} },
      ],
      edges: [{ id: 'e1', from: 'trigger', to: 'done', port: 'out' }],
      ...(site ? { scope: { plugin: 'site', id: site } } : {}),
    } as Prefill['definition'],
    ...(title !== '' && [...title].length <= MAX_TITLE ? { title } : {}),
  };
}
