// Test fixtures for the tree, describe panel and object tab: sources of each kind and a fake server for their routes.
import { act } from '@testing-library/react';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { DataExplorerCapabilities, DataExplorerObject, DataExplorerSource } from '../api';
import extension from '../index';

export const ALL: DataExplorerCapabilities = {
  objects: true, describe: true, browse: 'page', browseSort: true, count: true, explain: false, cancel: 'request',
  multipleResults: false, parameters: false, export: false, savedQueries: false, manageSavedQueries: false,
};

export const source = (name: string, over: Partial<DataExplorerSource> = {}): DataExplorerSource => ({
  name, description: name, language: 'sql', templates: [], parameters: [], readOnly: true, ...over,
});
export const object = (name: string, over: Partial<DataExplorerObject> = {}): DataExplorerObject => ({ name, label: name, type: 'table', ...over });

export const RELATIONAL = source('pg', { language: 'sql', dialect: 'postgres', kind: 'relational', terms: { object: 'table', field: 'column', namespace: 'schema' }, capabilities: ALL });
export const DOCUMENT = source('mongo', { language: 'json', kind: 'document', terms: { object: 'collection', field: 'field', namespace: 'database' }, capabilities: ALL });
export const KEYVALUE = source('cache', { language: 'redis', kind: 'keyvalue', terms: { object: 'key', field: 'field' }, capabilities: { ...ALL, browse: 'cursor', browseSort: false } });
export const SEARCH = source('search', { language: 'elasticsearch', kind: 'search', terms: { object: 'index', field: 'field' }, capabilities: ALL });

type Reply = unknown;
export interface Routes {
  objects?: (url: URL) => Reply | Promise<Reply>;
  describe?: (url: URL) => Reply | Promise<Reply>;
  browse?: (body: Record<string, unknown>) => Reply | Promise<Reply>;
  count?: (body: Record<string, unknown>) => Reply | Promise<Reply>;
  schema?: (url: URL) => Reply | Promise<Reply>;
  relations?: (url: URL) => Reply | Promise<Reply>;
  access?: (url: URL) => Reply | Promise<Reply>;
}

const reply = async (value: Reply | Promise<Reply>): Promise<Response> => {
  const out = await value;
  if (out instanceof Response) return out;
  return out === undefined ? json({ error: 'not found' }, 404) : json(out);
};

/** Mounts the page against a fake server; `routes` answer the object routes. */
export async function mountPage(sources: DataExplorerSource[], routes: Routes = {}, options: { path?: string; language?: string } = {}) {
  const state = fakeConsole('data-explorer', {
    path: options.path ?? '/',
    language: options.language,
    server: (p, init) => {
      const url = new URL(p, 'http://server');
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      const path = url.pathname;
      if (path.endsWith('/data-explorer/sources')) return json(sources);
      if (path.endsWith('/objects/describe')) return reply(routes.describe?.(url));
      if (path.endsWith('/objects/browse')) return reply(routes.browse?.(body));
      if (path.endsWith('/objects/count')) return reply(routes.count?.(body));
      if (path.endsWith('/data-explorer/objects')) return reply(routes.objects?.(url));
      if (path.endsWith('/data-explorer/relations')) return reply(routes.relations?.(url));
      if (path.endsWith('/data-explorer/access')) return reply(routes.access?.(url));
      if (path.endsWith('/data-explorer/schema')) return reply(routes.schema?.(url));
      return json({ error: 'not found' }, 404);
    },
  });
  const unmount = await mountExtension(extension, state.context);
  return { state, unmount, requests: (suffix: string) => state.state.requests.filter(r => new URL(r.path, 'http://server').pathname.endsWith(suffix)) };
}

export const flush = (ms = 0) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
