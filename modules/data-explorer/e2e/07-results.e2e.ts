import { readFile } from 'node:fs/promises';
import { expect, gridRows, openExplorer, openMenu, resultGrid, runQuery, test } from './support';
import type { Page } from '@playwright/test';

const FORMULAS = "select '=1+1' as f, '+cmd' as p, '-2+3' as m, '@sum' as a, 'plain' as t, 12 as n, '-5' as neg";
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

test.describe('the results grid', () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test('a column is resized by dragging its edge and with the arrow keys; the width is kept', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, 'select id, name, email from customers limit 3');
    const handle = resultGrid(page).getByRole('separator', { name: 'Resize column name' });
    const before = Number(await handle.getAttribute('aria-valuenow'));
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    const dragged = Number(await handle.getAttribute('aria-valuenow'));
    expect(dragged).toBeGreaterThan(before + 40);
    const header = resultGrid(page).getByRole('columnheader', { name: /^name/ });
    expect(Math.round((await header.boundingBox())!.width)).toBe(dragged);
    await handle.focus();
    await page.keyboard.press('ArrowLeft');
    expect(Number(await handle.getAttribute('aria-valuenow'))).toBeLessThan(dragged);
    // Never narrower than the minimum
    for (let i = 0; i < 80; i++) await page.keyboard.press('ArrowLeft');
    expect(Number(await handle.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(48);
  });

  test('a click selects a row and opens its record, which steps through rows and closes with Escape', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, 'select id, name, balance from customers order by id limit 5');
    await resultGrid(page).getByRole('gridcell', { name: 'Customer 3' }).click();
    const record = page.getByRole('complementary', { name: 'Row 3' });
    await expect(record).toBeVisible();
    await expect(record.getByText('40.11')).toBeVisible();
    await expect(resultGrid(page).getByRole('row', { selected: true })).toContainText('Customer 3');
    await record.getByRole('button', { name: 'Next row' }).click();
    await expect(page.getByRole('complementary', { name: 'Row 4' })).toContainText('Customer 4');
    await page.getByRole('button', { name: 'Previous row' }).click();
    await page.getByRole('button', { name: 'Previous row' }).click();
    await expect(page.getByRole('complementary', { name: 'Row 2' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('complementary', { name: /^Row/ })).toHaveCount(0);
  });

  test('arrow keys move the selection, Ctrl+C copies the cell', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, 'select id, name from customers order by id limit 5');
    await resultGrid(page).getByRole('gridcell', { name: 'Customer 1' }).click();
    await page.getByRole('complementary', { name: 'Row 1' }).getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('complementary', { name: /^Row/ })).toHaveCount(0);
    await resultGrid(page).getByRole('gridcell', { name: 'Customer 1' }).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press(`ControlOrMeta+c`);
    await expect.poll(() => clipboard(page)).toBe('Customer 2');
  });

  test('Copy as CSV neutralises text a spreadsheet would run as a formula, and leaves numbers; "Copy raw values" turns that off', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, FORMULAS);
    await openMenu(page, page.getByRole('button', { name: 'Copy', exact: true }));
    await page.getByRole('menuitem', { name: 'All loaded rows: CSV' }).click();
    await expect(page.getByText('Rows copied: 1')).toBeVisible();
    const lines = (await clipboard(page)).trim().split(/\r?\n/);
    expect(lines[0]).toBe('f,p,m,a,t,n,neg');
    // "=1+1" and the others start with a quote; the number 12 and the text "-5" (a plain number) are untouched
    expect(lines[1]).toBe("'=1+1,'+cmd,'-2+3,'@sum,plain,12,-5");

    await openMenu(page, page.getByRole('button', { name: 'Copy', exact: true }));
    await page.getByRole('menuitem', { name: 'Copy raw values' }).click();
    await openMenu(page, page.getByRole('button', { name: 'Copy', exact: true }));
    await page.getByRole('menuitem', { name: 'All loaded rows: CSV' }).click();
    await expect.poll(async () => (await clipboard(page)).trim().split(/\r?\n/)[1]).toBe('=1+1,+cmd,-2+3,@sum,plain,12,-5');
    // JSON is never changed
    await openMenu(page, page.getByRole('button', { name: 'Copy', exact: true }));
    await page.getByRole('menuitem', { name: 'All loaded rows: JSON' }).click();
    await expect.poll(async () => (await clipboard(page)).includes('"=1+1"')).toBe(true);
  });

  test('Export downloads the rows as CSV with the same neutralising, and as JSON', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, FORMULAS);
    const csv = page.waitForEvent('download');
    await openMenu(page, page.getByRole('button', { name: 'Export', exact: true }));
    await page.getByRole('menuitem', { name: 'CSV' }).click();
    const download = await csv;
    expect(download.suggestedFilename()).toMatch(/\.csv$/);
    const text = (await readFile((await download.path())!, 'utf8')).trim().split(/\r?\n/);
    expect(text[0]).toBe('f,p,m,a,t,n,neg');
    expect(text[1]).toBe("'=1+1,'+cmd,'-2+3,'@sum,plain,12,-5");

    const json = page.waitForEvent('download');
    await openMenu(page, page.getByRole('button', { name: 'Export', exact: true }));
    await page.getByRole('menuitem', { name: 'JSON', exact: true }).click();
    const body = JSON.parse(await readFile((await (await json).path())!, 'utf8'));
    expect(JSON.stringify(body)).toContain('=1+1');
  });

  test('the filter narrows the loaded rows, says how many, and clears', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, 'select id, name from customers order by id limit 50');
    await page.getByRole('searchbox', { name: 'Filter rows…' }).fill('Customer 4');
    await expect(page.getByText(/11 of 50 shown/)).toBeVisible();
    const rows = await gridRows(resultGrid(page));
    expect(rows.every((r) => r[2].includes('Customer 4'))).toBe(true);
    await page.getByRole('searchbox', { name: 'Filter rows…' }).press('Escape');
    await expect(page.getByRole('searchbox', { name: 'Filter rows…' })).toHaveValue('');
    await expect(page.getByText('shown')).toHaveCount(0);
  });

  test('sorting a result sorts every loaded row, not only the page; a second click reverses', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, 'select id, name from customers order by id limit 50');
    const name = resultGrid(page).getByRole('columnheader', { name: /^id/ });
    await name.click();
    await name.click();
    await expect(name).toHaveAttribute('aria-sort', 'descending');
    expect((await gridRows(resultGrid(page)))[0].slice(1)).toEqual(['50', 'Customer 50']);
  });

  test('the Chart tab draws bars, lines and a donut of the numbers', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, 'select id, balance from customers order by id limit 12');
    await page.getByRole('tab', { name: 'Chart' }).click();
    const chart = page.getByTestId('chart-svg');
    await expect(chart).toBeVisible();
    const box = (await chart.boundingBox())!;
    expect(box.width).toBeGreaterThan(200);
    expect(box.height).toBeGreaterThan(100);
    await page.getByRole('combobox', { name: 'Chart type' }).click();
    await page.getByRole('option', { name: 'Line' }).click();
    await expect(chart).toBeVisible();
    await page.getByRole('combobox', { name: 'Chart type' }).click();
    await page.getByRole('option', { name: 'Donut' }).click();
    await expect(chart).toBeVisible();
  });

  test('the Plan tab keeps the plan next to the rows; Hide plan removes it', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, 'select id from customers where id < 5');
    await page.getByRole('button', { name: 'Explain' }).click();
    await expect(page.getByRole('tab', { name: 'Plan' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: 'Results' })).toBeVisible();
    await page.getByRole('button', { name: 'Hide plan' }).click();
    await expect(page.getByRole('tab', { name: 'Plan' })).toHaveCount(0);
    await expect(resultGrid(page)).toBeVisible();
  });

  test('a long result pages: the page size and the page are in the URL', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, 'select * from generate_series(1, 95) as g');
    await expect(page.getByText('1–20 of 95')).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('21–40 of 95')).toBeVisible();
    await expect(page).toHaveURL(/rows-[^=]+-page=2/);
    expect((await gridRows(resultGrid(page)))[0].slice(1)).toEqual(['21']);
  });
});
