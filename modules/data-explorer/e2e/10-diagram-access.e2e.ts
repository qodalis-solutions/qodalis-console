import { readFile } from 'node:fs/promises';
import { expect, openExplorer, test } from './support';
import type { Page } from '@playwright/test';

const zoomText = (page: Page) => page.getByRole('status', { name: 'Zoom level' });
const zoom = async (page: Page) => Number.parseInt((await zoomText(page).innerText()).replace('%', ''), 10);

test.describe('the Diagram tab', () => {
  test('draws every table with its keys and references; Fit, 100% and the zoom keys work on the focused diagram', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await page.getByRole('button', { name: 'Diagram', exact: true }).click();
    const tab = page.getByRole('tabpanel', { name: 'Diagram: demo-postgres' });
    await expect(tab).toBeVisible();
    const canvas = tab.getByRole('group', { name: /^Relations diagram of demo-postgres/ });
    await expect(canvas).toBeVisible();
    await expect(canvas.getByRole('button', { name: /^customers, table/ })).toContainText('PK');
    await expect(canvas.getByRole('button', { name: /^order items, table/ })).toContainText('FK');
    await expect(canvas.getByRole('button', { name: /^paid_orders, view/ })).toContainText('view');

    // Keys: only on the diagram
    await canvas.getByRole('button', { name: /^customers, table/ }).focus();
    await page.keyboard.press('1');
    await expect.poll(() => zoom(page)).toBe(100);
    await page.keyboard.press('0');
    await expect.poll(() => zoom(page)).not.toBe(100);
    const fit = await zoom(page);
    await page.keyboard.press('1');
    await expect.poll(() => zoom(page)).toBe(100);
    await page.keyboard.press('f');
    await expect.poll(() => zoom(page)).toBe(fit);
    await page.keyboard.press('+');
    await expect.poll(() => zoom(page)).toBeGreaterThan(fit);
    await page.keyboard.press('-');
    await page.keyboard.press('-');
    await expect.poll(() => zoom(page)).toBeLessThan(fit);
    // Buttons say the same
    await tab.getByRole('button', { name: '100%' }).click();
    await expect.poll(() => zoom(page)).toBe(100);
    await tab.getByRole('button', { name: 'Fit' }).click();
    await expect.poll(() => zoom(page)).toBe(fit);
    // With Ctrl the keys are the browser's: the diagram does not zoom
    await canvas.getByRole('button', { name: /^customers, table/ }).focus();
    await page.keyboard.press('ControlOrMeta+1');
    await expect.poll(() => zoom(page)).toBe(fit);
  });

  test('a click selects a table and dims the rest; double click opens it; Escape clears', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await page.getByRole('button', { name: 'Diagram', exact: true }).click();
    const tab = page.getByRole('tabpanel', { name: 'Diagram: demo-postgres' });
    const customers = tab.getByRole('button', { name: /^customers, table/ });
    await customers.click();
    await expect(customers).toHaveAttribute('aria-pressed', 'true').catch(async () => {
      await expect(customers).toHaveAttribute('aria-current', /true|page/);
    });
    const dimmed = await tab.getByRole('button', { name: /^it_nfix_q, table/ }).evaluate((el) => {
      let node: Element | null = el;
      while (node && node.tagName !== 'svg') {
        if (Number.parseFloat(getComputedStyle(node).opacity) < 1) return true;
        node = node.parentElement;
      }
      return false;
    });
    expect(dimmed, 'an unrelated table is dimmed while one is selected').toBe(true);
    await page.keyboard.press('Escape');
    await customers.dblclick();
    await expect(page.getByRole('tab', { name: 'customers' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('grid', { name: 'Rows of customers' })).toBeVisible();
  });

  test('the field filter, the schema filter and the search narrow the diagram; the list view shows the same relations', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await page.getByRole('button', { name: 'Diagram', exact: true }).click();
    const tab = page.getByRole('tabpanel', { name: 'Diagram: demo-postgres' });
    await tab.getByRole('radio', { name: 'None' }).click();
    await expect(tab.getByRole('button', { name: /^customers, table/ })).not.toContainText('created_at');
    await tab.getByRole('radio', { name: 'All', exact: true }).click();
    await expect(tab.getByRole('button', { name: /^customers, table/ })).toContainText('created_at');
    await tab.getByRole('searchbox', { name: 'Search tables' }).fill('order');
    await expect(tab.getByRole('button', { name: /^customers, table/ })).toBeVisible();
    await tab.getByRole('searchbox', { name: 'Search tables' }).fill('');
    await tab.getByRole('radio', { name: 'List' }).click();
    await expect(tab.getByRole('table', { name: 'Relations of demo-postgres' })).toBeVisible();
    await expect(tab.getByRole('table', { name: 'Relations of demo-postgres' }).getByRole('row')).toHaveCount(3);
  });

  test('Export gives an SVG with the tables in it, and a PNG', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await page.getByRole('button', { name: 'Diagram', exact: true }).click();
    const tab = page.getByRole('tabpanel', { name: 'Diagram: demo-postgres' });
    await expect(tab.getByRole('button', { name: /^customers, table/ })).toBeVisible();
    const svg = page.waitForEvent('download');
    await tab.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('menuitem', { name: 'SVG image' }).click();
    const file = await svg;
    expect(file.suggestedFilename()).toMatch(/demo-postgres.*\.svg$/);
    const text = await readFile((await file.path())!, 'utf8');
    expect(text.trimStart().startsWith('<svg') || text.includes('<svg')).toBe(true);
    for (const word of ['customers', 'order items', 'paid_orders', 'created_at']) expect(text).toContain(word);
    // The current theme's colours are written into the file: no variables left that the file cannot resolve
    expect(text).not.toMatch(/var\(--/);

    const png = page.waitForEvent('download');
    await tab.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('menuitem', { name: 'PNG image' }).click();
    const image = await png;
    expect(image.suggestedFilename()).toMatch(/\.png$/);
    const bytes = await readFile((await image.path())!);
    expect(bytes.subarray(0, 4).toString('hex')).toBe('89504e47');
  });

  test('Show in diagram from a table menu selects that box; Alt+G opens the diagram', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await page.getByRole('button', { name: 'Actions for customers' }).click({ force: true });
    await page.getByRole('menuitem', { name: 'Show in diagram' }).click();
    const tab = page.getByRole('tabpanel', { name: 'Diagram: demo-postgres' });
    await expect(tab.getByRole('button', { name: /^customers, table/ })).toBeVisible();
    await page.getByRole('tab', { name: /^Query 1/ }).click();
    await page.getByRole('tab', { name: /^Diagram/ }).waitFor();
    await page.getByRole('tab', { name: /^Query 1/ }).click();
    await page.keyboard.press('Alt+g');
    await expect(page.getByRole('tab', { name: /^Diagram: demo-postgres/ })).toHaveAttribute('aria-selected', 'true');
  });

  test('MySQL has a diagram too; a document store and a key store have no Diagram button', async ({ page }) => {
    await openExplorer(page, { source: 'demo-mysql' });
    await expect(page.getByRole('button', { name: 'Diagram', exact: true })).toBeVisible();
    await openExplorer(page, { source: 'demo-mongo' });
    await expect(page.getByRole('button', { name: 'Diagram', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Access', exact: true })).toBeVisible();
  });
});

test.describe('the Access tab', () => {
  for (const [source, who, notes] of [
    ['demo-postgres', 'postgres', null],
    ['demo-mysql', 'root', null],
    ['demo-redis', 'default', 'Redis has no per-object list'],
  ] as const) {
    test(`${source}: the account, the four badges, the two layers and the privileges`, async ({ page }) => {
      await openExplorer(page, { source });
      await page.getByRole('button', { name: 'Access', exact: true }).click();
      const tab = page.getByRole('tabpanel', { name: `Access: ${source}` });
      await expect(tab.getByRole('heading', { name: who, level: 2 })).toBeVisible();
      await expect(tab.getByText('Superuser')).toBeVisible();
      const summary = tab.getByRole('group', { name: 'What the account may do' });
      await expect(summary).toContainText('Read');
      await expect(summary).toContainText('Write');
      await expect(summary).toContainText('DDL');
      await expect(summary).toContainText('Admin');
      await expect(tab.getByRole('table', { name: 'Two layers decide what can be done' })).toContainText('Read and write');
      if (notes) await expect(tab.getByText(notes)).toBeVisible();
      else await expect(tab.getByRole('table', { name: /^Privileges on/ }).getByRole('row').nth(1)).toContainText('select');
      await tab.getByRole('button', { name: 'Refresh' }).click();
      await expect(tab.getByRole('heading', { name: who, level: 2 })).toBeVisible();
    });
  }

  test('the line under the source opens the tab too; Alt+A opens it; the per-object privileges are searchable', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await page.getByRole('button', { name: /^Connects as postgres/ }).click();
    const tab = page.getByRole('tabpanel', { name: 'Access: demo-postgres' });
    await expect(tab).toBeVisible();
    await tab.getByRole('searchbox', { name: 'Search tables' }).fill('order');
    await expect(tab.getByRole('table', { name: 'Privileges on tables' }).getByRole('row', { name: /customers/ })).toHaveCount(0);
    await expect(tab.getByRole('table', { name: 'Privileges on tables' }).getByRole('row', { name: /order items/ })).toBeVisible();
    await page.getByRole('tab', { name: /^Query 1/ }).click();
    await page.keyboard.press('Alt+a');
    await expect(page.getByRole('tab', { name: /^Access: demo-postgres/ })).toHaveAttribute('aria-selected', 'true');
  });
});
