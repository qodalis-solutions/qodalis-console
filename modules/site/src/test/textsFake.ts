import { json } from '@qodalis/console-kit/testing';

type Answer = Response | undefined;

export interface TextsFake {
  /** The site's texts, by name (the fake keeps them as the server would). */
  texts: Record<string, string>;
  calls?: Array<{ method: string; route: string; body: unknown }>;
  /** What the next PUT answers `rebuilt` (a live site shows the text). */
  rebuilt?: boolean;
  /** What the PUT adds to its answer (`live`, `reason`), as a server that cannot rebuild or is busy would. */
  saved?: { live?: boolean; reason?: string };
  /** Where each text is shown (`usedBy` of the list items); a DELETE without `?force=1` of a used one answers 409 `text_in_use`. */
  usedBy?: Record<string, Array<{ pageId?: string; pageTitle?: string; partId?: string; partName?: string }>>;
  /** The query of the last DELETE. */
  query?: string;
}

/** `GET /sites/{id}/texts`, `PUT` and `DELETE /sites/{id}/texts/{name}` over a map, as the Node server answers them. */
export function textsOverride(fake: TextsFake) {
  return (method: string, route: string, body: unknown, query: URLSearchParams): Answer => {
    let m: RegExpMatchArray | null;
    if (/^\/sites\/[^/]+\/texts$/.test(route) && method === 'GET') {
      const all = Object.entries(fake.texts).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, value]) => ({ name, value, ...(fake.usedBy ? { usedBy: fake.usedBy[name] ?? [] } : {}) }));
      const size = Number(query.get('size') ?? 20);
      const page = Number(query.get('page') ?? 1);
      return json({ items: all.slice((page - 1) * size, page * size), total: all.length });
    }
    if ((m = route.match(/^\/sites\/[^/]+\/texts\/([^/]+)$/))) {
      const name = decodeURIComponent(m[1]);
      fake.calls?.push({ method, route, body });
      if (method === 'PUT') {
        const value = (body as { value: string }).value;
        const changed = fake.texts[name] !== value;
        fake.texts[name] = value;
        return json({ name, value, changed, rebuilt: !!fake.rebuilt && changed, ...(fake.saved ?? {}) });
      }
      if (method === 'DELETE') {
        fake.query = query.toString() || undefined;
        if ((fake.usedBy?.[name] ?? []).length > 0 && query.get('force') !== '1') return json({ error: 'in use', code: 'text_in_use', usedBy: fake.usedBy![name] }, 409);
        if (!(name in fake.texts)) return json({ error: 'not found', code: 'not_found' }, 404);
        delete fake.texts[name];
        return new Response(null, { status: 204 });
      }
    }
    return undefined;
  };
}
