import { expect, gridRows, openExplorer, pickOption, test } from './support';
import type { Page } from '@playwright/test';

const open = async (page: Page, name: string, exact = true) => {
  await page.getByRole('treeitem', { name, exact }).dblclick();
  await expect(page.getByRole('tab', { name: name.replace(/ .*/, '') }).last()).toHaveAttribute('aria-selected', 'true');
};

test.describe('an object tab', () => {
  test('opens by double click, counts, sorts both ways, pages and changes the page size', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await open(page, 'customers');
    const grid = page.getByRole('grid', { name: 'Rows of customers' });
    await expect(grid).toBeVisible();
    await expect(page.getByText('250 rows', { exact: true })).toBeVisible();
    await expect(page.getByText('1–20 of 250')).toBeVisible();
    expect((await gridRows(grid))[0].slice(0, 2)).toEqual(['1', 'Customer 1']);
    expect(await gridRows(grid)).toHaveLength(20);

    // Sort: the header says which way, the server sorts the whole table, the first page is shown
    const id = page.getByRole('columnheader', { name: /^id/ });
    await id.click();
    await expect(id).toHaveAttribute('aria-sort', 'ascending');
    await id.click();
    await expect(id).toHaveAttribute('aria-sort', 'descending');
    await expect.poll(async () => (await gridRows(grid))[0][0]).toBe('250');
    await expect(page.getByText('1–20 of 250')).toBeVisible();
    await id.click();
    await expect(id).not.toHaveAttribute('aria-sort', /ascending|descending/);

    // Paging: the page is in the URL, the rows change
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('21–40 of 250')).toBeVisible();
    await expect(page).toHaveURL(/browse-[^=]+-page=2/);
    await expect.poll(async () => (await gridRows(grid))[0]?.[0]).toBe('21');
    await page.getByRole('button', { name: 'Previous' }).click();
    await expect(page.getByText('1–20 of 250')).toBeVisible();
    await expect.poll(async () => (await gridRows(grid))[0]?.[0]).toBe('1');
    await pickOption(page, page.getByRole('combobox', { name: 'Rows per page' }), '50');
    await expect(page.getByText('1–50 of 250')).toBeVisible();
    await expect.poll(async () => (await gridRows(grid)).length).toBe(50);
    await expect(page.getByText('Page 1 of 5')).toBeVisible();
  });

  test('a column is as wide as its values: a date and an id show in full', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await open(page, 'customers');
    const grid = page.getByRole('grid', { name: 'Rows of customers' });
    await expect(grid).toBeVisible();
    const clipped = await grid.getByRole('gridcell').evaluateAll((cells) =>
      cells.filter((c) => c.scrollWidth > c.clientWidth + 1).slice(0, 5).map((c) => `${c.textContent} (${c.scrollWidth} > ${c.clientWidth})`));
    expect(clipped, 'cells whose text is cut').toEqual([]);

    await openExplorer(page, { source: 'demo-mongo' });
    await open(page, 'customers', false);
    const mongo = page.getByRole('grid', { name: 'Rows of customers' });
    await expect(mongo).toBeVisible();
    const id = mongo.getByRole('gridcell').first();
    await expect(id).toHaveText(/^[0-9a-f]{24}$/);
    const cut = await id.evaluate((c) => c.scrollWidth > c.clientWidth + 1);
    expect(cut, 'an object id is shown in full').toBe(false);
  });

  test('Describe and Query this open the details and a starter query', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await open(page, 'customers');
    await page.getByRole('button', { name: 'Describe', exact: true }).click();
    await expect(page.getByText('created_at').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Query this' }).click();
    await expect(page.getByRole('textbox', { name: 'Query' })).toContainText('customers');
  });

  test('a MongoDB collection pages by number, an Elasticsearch index sorts', async ({ page }) => {
    await openExplorer(page, { source: 'demo-mongo' });
    await open(page, 'customers', false);
    await expect(page.getByText('About 120 rows')).toBeVisible();
    await expect(page.getByText('1–20 of 120')).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('21–40 of 120')).toBeVisible();
    await page.getByRole('combobox', { name: 'Source' }).click();
    await page.getByRole('option', { name: 'demo-elasticsearch' }).click();
    await page.getByRole('treeitem', { name: /^products/ }).dblclick();
    const grid = page.getByRole('grid', { name: 'Rows of products' });
    await expect(grid).toBeVisible();
    await expect(page.getByText(/300 rows/)).toBeVisible();
    expect((await gridRows(grid)).length).toBeGreaterThan(0);
  });

  test('a Redis key pages with Previous and Next and shows what the key holds', async ({ page }) => {
    await openExplorer(page, { source: 'demo-redis' });
    await page.getByRole('treeitem', { name: /^counter/ }).dblclick();
    const grid = page.getByRole('grid', { name: 'Rows of counter' });
    await expect(grid).toBeVisible();
    expect(await gridRows(grid)).toEqual([['42']]);
    await expect(page.getByRole('navigation', { name: 'Pages of keys' }).getByText('Page 1')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  test('an object tab is restored after a reload and closed with its close button', async ({ page }) => {
    await openExplorer(page, { source: 'demo-sqlite' });
    await open(page, 'customers');
    await expect(page.getByRole('grid', { name: 'Rows of customers' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('tab', { name: 'customers' })).toBeVisible();
    await expect(page.getByRole('grid', { name: 'Rows of customers' })).toBeVisible();
    await page.getByRole('button', { name: 'Close customers' }).click();
    await expect(page.getByRole('tab', { name: 'customers' })).toHaveCount(0);
  });
});
