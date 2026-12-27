import { coveredControls, editor, expect, expectNoHorizontalScroll, openExplorer, overlappingControls, reachableControls, resultGrid, runQuery, setQuery, test } from './support';
import type { Page } from '@playwright/test';

const VIEWPORTS = [
  { name: 'phone 390x844', width: 390, height: 844, phone: true },
  { name: 'narrow desktop 1024x700', width: 1024, height: 700, phone: false },
] as const;

const workbench = (page: Page) => page.getByRole('main');

/** The checks every state must pass: nothing sticks out sideways, no two controls overlap, none is covered. */
async function expectSound(page: Page, state: string) {
  await expectNoHorizontalScroll(page);
  const main = workbench(page);
  // Coverage is judged at the top of the page: scrolled under the sticky bar is a scroll position, not a layout
  await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('main, #root, body').forEach((e) => { e.scrollTop = 0; }); });
  expect(await reachableControls(page, main), `${state}: controls outside the window`).toEqual([]);
  expect(await overlappingControls(main), `${state}: controls on top of each other`).toEqual([]);
  expect(await coveredControls(main), `${state}: controls under something`).toEqual([]);
}

for (const viewport of VIEWPORTS) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    const area = async (page: Page, name: 'Objects' | 'Query' | 'Results') => {
      if (viewport.phone) await page.getByRole('tablist', { name: 'Workbench area' }).getByRole('tab', { name, exact: true }).click();
    };

    test('the query area, with the parameters panel and the first-run hint', async ({ page }) => {
      await openExplorer(page, { source: 'demo-postgres' });
      await area(page, 'Query');
      await expect(editor(page)).toBeVisible();
      await expectSound(page, 'empty query');
      await setQuery(page, 'select @first_parameter as a, @second_parameter as b, @third as c');
      await expect(page.getByRole('region', { name: 'Parameters' })).toBeVisible();
      await expectSound(page, 'query with parameters');
      await page.getByRole('region', { name: 'Parameters' }).getByRole('button', { name: 'Raw' }).click();
      await expectSound(page, 'parameters as raw JSON');
      await page.getByRole('region', { name: 'Parameters' }).getByRole('button', { name: 'Preview' }).click();
      await expectSound(page, 'parameters preview');
    });

    test('the first-run hint stays inside the window', async ({ page }) => {
      await openExplorer(page, { source: 'demo-postgres' });
      await area(page, 'Query');
      const hint = page.getByRole('note');
      await expect(hint).toBeVisible();
      const box = (await hint.boundingBox())!;
      expect(box.x, 'hint starts inside the window').toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, 'hint ends inside the window').toBeLessThanOrEqual(viewport.width);
      // and it is not cut by a parent
      const cut = await hint.evaluate((el) => {
        const r = el.getBoundingClientRect();
        for (let p = el.parentElement; p; p = p.parentElement) {
          const s = getComputedStyle(p);
          if (/(hidden|auto|scroll)/.test(s.overflowX)) {
            const pr = p.getBoundingClientRect();
            if (r.right > pr.right + 1 || r.left < pr.left - 1) return `${p.tagName}.${String(p.className).slice(0, 40)}`;
          }
        }
        return '';
      });
      expect(cut, 'a parent cuts the hint').toBe('');
    });

    test('the results area: a wide grid scrolls inside itself, the page does not', async ({ page }) => {
      await openExplorer(page, { source: 'demo-postgres' });
      await area(page, 'Query');
      await runQuery(page, 'select * from customers order by id limit 60');
      await area(page, 'Results');
      await expect(resultGrid(page)).toBeVisible();
      await expectSound(page, 'results');
      const scrolls = await resultGrid(page).evaluate((el) => {
        let node: HTMLElement | null = el;
        while (node) {
          if (node.scrollWidth > node.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(node).overflowX)) return true;
          node = node.parentElement;
        }
        return false;
      });
      expect(scrolls, 'the grid has its own horizontal scroll').toBe(true);
      await resultGrid(page).getByRole('gridcell', { name: 'Customer 3' }).click();
      // A wide page has a panel beside the grid, a phone a full-screen dialog
      const record = page.getByRole('complementary', { name: 'Row 3' }).or(page.getByRole('dialog', { name: 'Row 3' }));
      await expect(record).toBeVisible();
      const box = (await record.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(box.width).toBeGreaterThan(200);
      await expect(record.getByRole('button', { name: 'Close' })).toBeInViewport();
      await expect(record.getByRole('button', { name: 'Next row' })).toBeInViewport();
      // The footer's buttons can be clicked: nothing sits over their middle
      for (const name of ['Copy', 'Previous row', 'Next row']) {
        const button = record.getByRole('button', { name, exact: true });
        const b = (await button.boundingBox())!;
        const under = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.textContent ?? '', [b.x + b.width / 2, b.y + b.height / 2]);
        expect(under, `${name} is reachable`).toBe(name);
      }
      await expectNoHorizontalScroll(page);
    });

    test('the objects area: the tree, Saved and History', async ({ page }) => {
      await openExplorer(page, { source: 'demo-postgres' });
      await runQuery(page, 'select 1');
      await area(page, 'Objects');
      await expect(page.getByRole('tree', { name: 'Browse tables' })).toBeVisible();
      await page.getByRole('region', { name: 'History' }).getByRole('button', { name: 'History', exact: true }).click();
      await expectSound(page, 'objects, history open');
      for (const name of ['customers', 'orders']) await expect(page.getByRole('treeitem', { name, exact: true }).first()).toBeVisible();
    });

    test('an object tab, the diagram and the access tab', async ({ page }) => {
      await openExplorer(page, { source: 'demo-postgres' });
      await area(page, 'Objects');
      await page.getByRole('treeitem', { name: 'customers', exact: true }).dblclick();
      await expect(page.getByRole('grid', { name: 'Rows of customers' })).toBeVisible();
      await expectSound(page, 'object tab');
      await area(page, 'Objects');
      await page.getByRole('button', { name: 'Diagram', exact: true }).click();
      await expect(page.getByRole('group', { name: /^Relations diagram/ })).toBeVisible();
      await expectSound(page, 'diagram');
      await area(page, 'Objects');
      await page.getByRole('button', { name: 'Access', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'postgres', level: 2 })).toBeVisible();
      await expectSound(page, 'access');
    });

    test('the save dialog and the shortcut sheet fit the window', async ({ page }) => {
      await openExplorer(page, { source: 'demo-postgres' });
      await area(page, 'Query');
      await setQuery(page, 'select 1');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Save query' });
      await expect(dialog).toBeVisible();
      // The dialog slides in: measure once it stopped
      await expect.poll(async () => { const b = (await dialog.boundingBox())!; return Math.round(b.y + b.height); }).toBeLessThanOrEqual(viewport.height);
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y).toBeGreaterThanOrEqual(0);
      await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeInViewport();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
      const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
      await expect.poll(async () => { const b = (await sheet.boundingBox())!; return Math.round(b.y + b.height); }).toBeLessThanOrEqual(viewport.height);
      const sheetBox = (await sheet.boundingBox())!;
      expect(sheetBox.x + sheetBox.width).toBeLessThanOrEqual(viewport.width);
      expect(sheetBox.y).toBeGreaterThanOrEqual(0);
    });

    test('a write question and an error fit and stay readable', async ({ page }) => {
      await openExplorer(page, { source: 'demo-postgres' });
      await area(page, 'Query');
      await setQuery(page, 'create table it_e2e_layout_never_run (id int, a_rather_long_column_name_that_wraps text)');
      await page.getByRole('button', { name: 'Run', exact: true }).click();
      await area(page, 'Results');
      const card = page.getByRole('alert', { name: 'This will change data' });
      await expect(card).toBeVisible();
      await expectSound(page, 'write question');
      const box = (await card.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      await card.getByRole('button', { name: 'Cancel' }).click();
    });
  });
}
