import { expect, test as base, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { BASE_URL, PAGE_PATH, PASSWORD, PREFIX, USER } from './env';

export const MOD = 'ControlOrMeta';
export const API = `${BASE_URL}/api/qcli/data-explorer`;

/** What a spec adds to remove again (also when the spec fails). */
export interface Cleanup { add(task: () => Promise<unknown>): void }

export interface ServerApi {
  get<T = unknown>(path: string): Promise<{ status: number; body: T }>;
  post<T = unknown>(path: string, body: unknown): Promise<{ status: number; body: T }>;
  del(path: string): Promise<number>;
  /** Runs a statement that changes data the way the page does: the first answer asks, the second carries the token. */
  write(source: string, query: string): Promise<{ ok: boolean; error?: string }>;
  run(source: string, query: string): Promise<{ ok: boolean; rows: unknown[]; error?: string }>;
}

async function login(request: APIRequestContext): Promise<string> {
  const res = await request.post(`${BASE_URL}/api/v1/qcli/auth/login`, { data: { username: USER, password: PASSWORD } });
  expect(res.ok(), 'sign-in through the API').toBeTruthy();
  return ((await res.json()) as { token: string }).token;
}

function serverApi(request: APIRequestContext, token: string): ServerApi {
  const headers = { Authorization: `Bearer ${token}` };
  const api: ServerApi = {
    async get(path) {
      const res = await request.get(`${API}${path}`, { headers });
      return { status: res.status(), body: await res.json().catch(() => null) };
    },
    async post(path, body) {
      const res = await request.post(`${API}${path}`, { headers, data: body });
      return { status: res.status(), body: await res.json().catch(() => null) };
    },
    async del(path) {
      return (await request.delete(`${API}${path}`, { headers })).status();
    },
    async write(source, query) {
      type Answer = { success?: boolean; error?: string; confirmation?: { token?: string } };
      const first = await api.post<Answer>('/execute', { source, query });
      if (first.body?.success) return { ok: true };
      const token = first.body?.confirmation?.token;
      if (!token) return { ok: false, error: first.body?.error };
      const second = await api.post<Answer>('/execute', { source, query, confirmationToken: token });
      return { ok: second.body?.success === true, error: second.body?.error };
    },
    async run(source, query) {
      const res = await api.post<{ success?: boolean; rows?: unknown[]; error?: string }>('/execute', { source, query });
      return { ok: res.body?.success === true, rows: res.body?.rows ?? [], error: res.body?.error };
    },
  };
  return api;
}

export const test = base.extend<{ cleanup: Cleanup; server: ServerApi }>({
  server: async ({ playwright }, provide) => {
    const request = await playwright.request.newContext();
    try {
      await provide(serverApi(request, await login(request)));
    } finally {
      await request.dispose();
    }
  },
  // Depends on `server` so that the server session is still open while the tasks run (fixtures end in the reverse order)
  cleanup: async ({ server }, provide) => {
    void server;
    const tasks: Array<() => Promise<unknown>> = [];
    await provide({ add: (task) => { tasks.push(task); } });
    for (const task of tasks.reverse()) await task().catch(() => undefined);
  },
});
export { expect };

/** The page, open on a source, with the editor ready. */
export async function openExplorer(page: Page, options: { source?: string; query?: string; object?: string; tab?: string } = {}): Promise<void> {
  const params = new URLSearchParams();
  if (options.source) params.set('source', options.source);
  if (options.query) params.set('query', options.query);
  if (options.object) params.set('object', options.object);
  if (options.tab) params.set('tab', options.tab);
  const qs = params.toString();
  await page.goto(`${BASE_URL}${PAGE_PATH}${qs ? `?${qs}` : ''}`);
  await expect(page.getByRole('heading', { name: 'Data explorer', level: 2 })).toBeVisible();
  // A wide page has the workbench as one group, a phone has its three areas as tabs
  await expect(page.getByRole('group', { name: 'Data explorer workbench' }).or(page.getByRole('tablist', { name: 'Workbench area' }))).toBeVisible();
  await expect(editor(page).or(page.getByRole('tree')).first()).toBeAttached();
}

export const editor = (page: Page): Locator => page.getByRole('textbox', { name: 'Query' });

/** Replaces the text of the editor the way a person pastes it. */
export async function setQuery(page: Page, text: string): Promise<void> {
  const box = editor(page);
  await box.click();
  await page.keyboard.press(`${MOD}+a`);
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(text);
  // The completion list opens while typing; it would take the next Enter
  await page.keyboard.press('Escape');
  await expect(box).toContainText(text.split('\n')[0].slice(0, 20));
}

export const runButton = (page: Page): Locator => page.getByRole('button', { name: 'Run', exact: true });
export const resultGrid = (page: Page): Locator => page.getByRole('grid', { name: 'Query result' });

/** Clicks Run and waits for a grid of the result. */
export async function runQuery(page: Page, text?: string): Promise<void> {
  if (text !== undefined) await setQuery(page, text);
  await runButton(page).click();
  await expect(resultGrid(page)).toBeVisible();
}

/** The text of a grid's body cells, row by row (without the row number column of a result). */
export async function gridRows(grid: Locator): Promise<string[][]> {
  const rows = grid.getByRole('row');
  const count = await rows.count();
  const out: string[][] = [];
  for (let i = 1; i < count; i++) out.push(await rows.nth(i).getByRole('gridcell').allInnerTexts());
  return out;
}

/** Picks an option of the page's own select (the source picker, the page size). */
export async function pickOption(page: Page, trigger: Locator, name: string | RegExp): Promise<void> {
  await trigger.click();
  await page.getByRole('option', { name }).click();
}

export async function pickSource(page: Page, name: string): Promise<void> {
  await pickOption(page, page.getByRole('combobox', { name: 'Source' }), name);
  await expect(page.getByRole('combobox', { name: 'Source' })).toContainText(name);
}

export const tabsOf = (page: Page): Locator => page.getByRole('tablist', { name: 'Query tabs' }).getByRole('tab');

export async function newTab(page: Page): Promise<void> {
  const before = await tabsOf(page).count();
  await page.getByRole('button', { name: 'New tab' }).click();
  await expect(tabsOf(page)).toHaveCount(before + 1);
}

/** Nothing of the page may stick out sideways: the document scrolls vertically only. */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(overflow.doc, 'the page scrolls sideways').toBeLessThanOrEqual(0);
  expect(overflow.body, 'the body scrolls sideways').toBeLessThanOrEqual(0);
}

/** Every visible button, link and field inside the root is inside the viewport horizontally and not clipped to nothing. */
export async function reachableControls(page: Page, root: Locator): Promise<string[]> {
  return root.evaluate((el) => {
    const bad: string[] = [];
    const width = window.innerWidth;
    for (const c of el.querySelectorAll<HTMLElement>('button, a[href], input, [role=tab], [role=combobox]')) {
      const r = c.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const style = getComputedStyle(c);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      // A control inside a scroller (the tab strip, a grid) is reached by scrolling, not by being in view
      let scroller: HTMLElement | null = c.parentElement;
      let scrolls = false;
      while (scroller && scroller !== el) {
        const s = getComputedStyle(scroller);
        if (/(auto|scroll)/.test(s.overflowX) && scroller.scrollWidth > scroller.clientWidth) { scrolls = true; break; }
        scroller = scroller.parentElement;
      }
      if (scrolls) continue;
      if (r.right > width + 1 || r.left < -1) bad.push(`${c.tagName} "${(c.getAttribute('aria-label') ?? c.textContent ?? '').trim().slice(0, 40)}" at ${Math.round(r.left)}..${Math.round(r.right)} of ${width}`);
    }
    return bad;
  });
}

/** Two visible controls must not overlap each other (what a scroller clips away does not count, nor the tab strip's scroll arrows over its fade). */
export async function overlappingControls(root: Locator): Promise<string[]> {
  return root.evaluate((el) => {
    /** The part of the control a person can see: its box cut by every scrolling or clipping ancestor. */
    const visible = (c: HTMLElement) => {
      let r = c.getBoundingClientRect();
      let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      for (let p = c.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(ps.overflowX + ps.overflowY)) {
          r = p.getBoundingClientRect();
          box = { left: Math.max(box.left, r.left), top: Math.max(box.top, r.top), right: Math.min(box.right, r.right), bottom: Math.min(box.bottom, r.bottom) };
        }
      }
      return box;
    };
    const items = [...el.querySelectorAll<HTMLElement>('button, input, [role=combobox], [role=tab]')]
      .filter((c) => {
        const r = c.getBoundingClientRect();
        const s = getComputedStyle(c);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !c.closest('[aria-hidden=true]') && !/^Scroll the tabs/.test(c.getAttribute('aria-label') ?? '');
      })
      .map((c) => ({ c, r: visible(c) }))
      .filter(({ r }) => r.right - r.left > 0 && r.bottom - r.top > 0);
    const bad: string[] = [];
    const label = (c: HTMLElement) => `${c.tagName} "${(c.getAttribute('aria-label') ?? c.textContent ?? '').trim().slice(0, 30)}"`;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        if (a.c.contains(b.c) || b.c.contains(a.c)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 2 && h > 2) bad.push(`${label(a.c)} overlaps ${label(b.c)}`);
      }
    }
    return bad;
  });
}

export { PREFIX };

/** Waits until nothing in the workbench scrolls any more (a menu opened while a pane still scrolls is closed by that scroll). */
export async function scrollIdle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => {
    const root = document.querySelector('[role=group][aria-label="Data explorer workbench"]');
    const scrollers = root ? [...root.querySelectorAll<HTMLElement>('*')].filter((e) => e.scrollHeight > e.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) : [];
    const read = () => scrollers.map((e) => e.scrollTop).join(',');
    let last = read();
    let still = 0;
    const tick = () => {
      const now = read();
      still = now === last ? still + 1 : 0;
      last = now;
      if (still >= 12) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
}

/** Opens a "..." menu the way a person does: the button is in view and still before the click (a scroll after the click closes the menu). */
export async function openMenu(page: Page, button: Locator): Promise<void> {
  await button.scrollIntoViewIfNeeded();
  await scrollIdle(page);
  await button.click();
  await expect(page.getByRole('menu')).toBeVisible();
}

/** Visible controls inside the viewport whose centre is covered by something else (a bar, an overlay): a person cannot click them. */
export async function coveredControls(root: Locator): Promise<string[]> {
  return root.evaluate((el) => {
    const bad: string[] = [];
    const label = (c: Element) => `${c.tagName} "${(c.getAttribute('aria-label') ?? c.textContent ?? '').trim().slice(0, 40)}"`;
    for (const c of el.querySelectorAll<HTMLElement>('button, a[href], input, [role=tab], [role=combobox], [role=separator][tabindex]')) {
      const r = c.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const s = getComputedStyle(c);
      if (s.visibility === 'hidden' || s.display === 'none' || c.closest('[aria-hidden=true]') || c.hasAttribute('disabled')) continue;
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
      // Hidden by a scroller's edge: the point is outside the scroller's box
      let clipped = false;
      for (let p = c.parentElement; p && p !== document.body; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (/(auto|scroll|hidden)/.test(ps.overflowX + ps.overflowY)) {
          const pr = p.getBoundingClientRect();
          if (x < pr.left || x > pr.right || y < pr.top || y > pr.bottom) { clipped = true; break; }
        }
      }
      if (clipped) continue;
      const top = document.elementFromPoint(x, y);
      // The tab strip's scroll arrows sit on the strip's fade by design
      if (top?.closest('[aria-label^="Scroll the tabs"]')) continue;
      if (top && !c.contains(top) && !top.contains(c)) bad.push(`${label(c)} is covered by ${label(top)}`);
    }
    return bad;
  });
}
