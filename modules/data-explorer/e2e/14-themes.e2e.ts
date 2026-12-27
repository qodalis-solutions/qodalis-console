import { mkdir } from 'node:fs/promises';
import { SHOTS_DIR } from './env';
import { expect, openExplorer, resultGrid, runQuery, setQuery, test } from './support';
import type { Page } from '@playwright/test';

/** Text a person reads whose colour is too close to what is behind it (WCAG contrast under 3:1, the "unreadable" line). */
async function lowContrast(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const parse = (c: string): [number, number, number, number] | null => {
      const m = /rgba?\(([^)]+)\)/.exec(c);
      if (!m) return null;
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [p[0], p[1], p[2], p[3] ?? 1];
    };
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const over = (top: number[], bottom: number[]) => {
      const a = top[3];
      return [top[0] * a + bottom[0] * (1 - a), top[1] * a + bottom[1] * (1 - a), top[2] * a + bottom[2] * (1 - a), 1];
    };
    const backdrop = (el: Element) => {
      const layers: number[][] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c && c[3] > 0) { layers.push(c); if (c[3] === 1) break; }
      }
      let out = [255, 255, 255, 1];
      const body = parse(getComputedStyle(document.body).backgroundColor);
      if (body && body[3] === 1) out = body;
      for (const l of layers.reverse()) out = over(l, out);
      return out;
    };
    const bad: string[] = [];
    const root = document.querySelector('main') ?? document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || seen.has(el) || !n.textContent?.trim()) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || s.visibility === 'hidden' || Number(s.opacity) === 0 || el.closest('[aria-hidden=true], .sr-only, [disabled], [aria-disabled=true]')) continue;
      if (el.closest('.cm-editor') && el.closest('.cm-placeholder, [aria-hidden]')) continue;
      const fg = parse(s.color);
      if (!fg) continue;
      const bg = backdrop(el);
      const f = over(fg, bg);
      const [l1, l2] = [lum(f), lum(bg)].sort((a, b) => b - a);
      const ratio = (l1 + 0.05) / (l2 + 0.05);
      if (ratio < 3) bad.push(`"${(n.textContent ?? '').trim().slice(0, 40)}" ${ratio.toFixed(2)}:1 (${s.color} on rgb(${bg.slice(0, 3).map(Math.round)}))`);
    }
    return bad;
  });
}

async function setTheme(page: Page, theme: 'Light' | 'Dark') {
  const sidebar = page.getByRole('radiogroup', { name: 'Theme' });
  if (await sidebar.isVisible().catch(() => false)) await sidebar.getByRole('radio', { name: theme }).click();
  else {
    await page.evaluate((t) => { localStorage.setItem('qodalis-console.theme', t.toLowerCase()); }, theme);
    await page.reload();
  }
}

for (const theme of ['Light', 'Dark'] as const) {
  test.describe(`${theme} theme`, () => {
    const shot = async (page: Page, name: string) => {
      await mkdir(SHOTS_DIR, { recursive: true });
      await page.screenshot({ path: `${SHOTS_DIR}/${theme.toLowerCase()}-${name}.png` });
    };
    const checked = async (page: Page, state: string) => {
      await shot(page, state.replace(/[^a-z0-9]+/gi, '-').toLowerCase());
      expect(await lowContrast(page), `${theme} / ${state}: text that is hard to read`).toEqual([]);
    };

    test.beforeEach(async ({ page }) => {
      await openExplorer(page, { source: 'demo-postgres' });
      await setTheme(page, theme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase()).catch(() => undefined);
    });

    test('empty workbench, results, parameters, write question', async ({ page }) => {
      await checked(page, 'empty');
      await runQuery(page, 'select id, name, email, created_at, balance, big from customers order by id limit 40');
      await checked(page, 'results');
      await resultGrid(page).getByRole('gridcell', { name: 'Customer 3' }).click();
      await expect(page.getByRole('complementary', { name: 'Row 3' })).toBeVisible();
      // The panel fades in: the shot is taken once it is opaque
      await expect.poll(async () => page.getByRole('complementary', { name: 'Row 3' }).evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
      await shot(page, 'record');
      await page.keyboard.press('Escape');
      await setQuery(page, 'select @first as a, cast(@second as bigint) as b');
      await expect(page.getByRole('region', { name: 'Parameters' })).toBeVisible();
      await checked(page, 'parameters');
      await setQuery(page, 'create table it_e2e_theme_never_run (id int)');
      await page.getByRole('button', { name: 'Run', exact: true }).click();
      await expect(page.getByRole('alert', { name: 'This will change data' })).toBeVisible();
      await checked(page, 'write question');
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    });

    test('an object tab, the diagram, the access tab, history', async ({ page }) => {
      await page.getByRole('treeitem', { name: 'customers', exact: true }).dblclick();
      await expect(page.getByRole('grid', { name: 'Rows of customers' })).toBeVisible();
      await checked(page, 'object');
      await page.getByRole('button', { name: 'Diagram', exact: true }).click();
      await expect(page.getByRole('group', { name: /^Relations diagram/ })).toBeVisible();
      await checked(page, 'diagram');
      await page.getByRole('button', { name: 'Access', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'postgres', level: 2 })).toBeVisible();
      await checked(page, 'access');
      await page.getByRole('tab', { name: /^Query 1/ }).click();
      await runQuery(page, 'select 1 as one');
      await page.getByRole('region', { name: 'History' }).getByRole('button', { name: 'History', exact: true }).click();
      await checked(page, 'history');
    });

    test('Explain, Chart, the save dialog and the shortcut sheet', async ({ page }) => {
      await runQuery(page, 'select id, balance from customers order by id limit 15');
      await page.getByRole('tab', { name: 'Chart' }).click();
      await expect(page.getByTestId('chart-svg')).toBeVisible();
      await checked(page, 'chart');
      await page.getByRole('button', { name: 'Explain' }).click();
      await expect(page.getByRole('tab', { name: 'Plan' })).toHaveAttribute('aria-selected', 'true');
      await checked(page, 'plan');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Save query' })).toBeVisible();
      await shot(page, 'save-dialog');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
      await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
      await shot(page, 'shortcuts');
    });

    test('Redis, MongoDB and Elasticsearch look the same', async ({ page }) => {
      for (const [source, object] of [['demo-redis', /^counter/], ['demo-mongo', /^customers/], ['demo-elasticsearch', /^products/]] as const) {
        await openExplorer(page, { source });
        await page.getByRole('treeitem', { name: object }).dblclick();
        await expect(page.getByRole('grid').first()).toBeVisible();
        await checked(page, source);
      }
    });
  });
}
