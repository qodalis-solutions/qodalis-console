import { request } from '@playwright/test';
import { BASE_URL, PASSWORD, PREFIX, USER } from './env';

/** A last sweep of what a failed run may have left behind: everything the specs create starts with `it_e2e_`. */
export default async function globalTeardown(): Promise<void> {
  const ctx = await request.newContext();
  try {
    const login = await ctx.post(`${BASE_URL}/api/v1/qcli/auth/login`, { data: { username: USER, password: PASSWORD } });
    if (!login.ok()) return;
    const headers = { Authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
    const api = `${BASE_URL}/api/qcli/data-explorer`;
    const exec = async (source: string, query: string) => {
      type Answer = { success?: boolean; confirmation?: { token?: string } };
      const first = (await (await ctx.post(`${api}/execute`, { headers, data: { source, query } })).json().catch(() => ({}))) as Answer;
      if (first.success || !first.confirmation?.token) return;
      await ctx.post(`${api}/execute`, { headers, data: { source, query, confirmationToken: first.confirmation.token } });
    };
    const objects = async (source: string): Promise<string[]> => {
      const res = await ctx.get(`${api}/objects?source=${source}&q=${PREFIX}&size=100`, { headers });
      const body = (await res.json().catch(() => ({}))) as { items?: Array<{ name: string }> };
      return (body.items ?? []).map((i) => i.name).filter((n) => n.includes(PREFIX));
    };
    for (const name of await objects('demo-postgres')) await exec('demo-postgres', `DROP TABLE IF EXISTS "${name.replace(/"/g, '""')}"`);
    for (const name of await objects('demo-mysql')) await exec('demo-mysql', `DROP TABLE IF EXISTS \`${name.replace(/`/g, '``')}\``);
    for (const name of await objects('demo-mongo')) await exec('demo-mongo', `db.${name}.drop()`);
    for (const name of await objects('demo-redis')) await exec('demo-redis', `DEL "${name}"`);
    for (const name of await objects('demo-elasticsearch')) await exec('demo-elasticsearch', `DELETE /${name}`);
    const saved = await ctx.get(`${api}/saved-queries?q=${PREFIX}&size=100`, { headers });
    const items = ((await saved.json().catch(() => ({}))) as { items?: Array<{ id: string; name: string }> }).items ?? [];
    for (const item of items) if (item.name.startsWith(PREFIX)) await ctx.delete(`${api}/saved-queries/${item.id}`, { headers });
  } finally {
    await ctx.dispose();
  }
}
