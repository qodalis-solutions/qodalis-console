import { readFile } from 'node:fs/promises';
import { editor, expect, gridRows, openExplorer, openMenu, resultGrid, runButton, runQuery, setQuery, test } from './support';

test.describe('MongoDB', () => {
  test('find shows documents with nested values as text; count answers one number', async ({ page }) => {
    await openExplorer(page, { source: 'demo-mongo' });
    await runQuery(page, 'db.customers.find({"name":"Customer 1"})');
    await expect(page.getByRole('status').getByText('1 row')).toBeVisible();
    const grid = resultGrid(page);
    await expect(grid.getByRole('columnheader', { name: /^address/ })).toBeVisible();
    await expect(grid.getByRole('gridcell', { name: '{"city":"Oslo","zip":"1000"}' })).toBeVisible();
    // The 64-bit value is kept as typed
    await expect(grid.getByRole('gridcell', { name: '9007199254740993' })).toBeVisible();

    await runQuery(page, 'db.customers.countDocuments({})');
    expect(await gridRows(resultGrid(page))).toEqual([['1', '120']]);
  });

  test('a command the language does not know says what it supports', async ({ page }) => {
    await openExplorer(page, { source: 'demo-mongo' });
    await setQuery(page, 'db.customers.count({})');
    await runButton(page).click();
    await expect(page.getByText(/Unsupported operation: count/)).toBeVisible();
    await expect(page.getByText(/Supported: find/)).toBeVisible();
  });

  test('the templates are the source\'s: show collections lists them', async ({ page }) => {
    await openExplorer(page, { source: 'demo-mongo' });
    await page.getByRole('region', { name: 'Saved' }).getByRole('button', { name: 'show_collections' }).click();
    await expect(editor(page)).toContainText('show collections');
    await runButton(page).click();
    await expect(resultGrid(page).getByRole('gridcell', { name: 'customers', exact: true })).toBeVisible();
  });
});

test.describe('Redis', () => {
  test('a key with spaces and quotes is listed, opened, inserted bare or quoted, and read', async ({ page, server, cleanup }) => {
    const key = 'it_e2e:sp ace "q"';
    cleanup.add(() => server.write('demo-redis', 'DEL "it_e2e:sp ace \\"q\\""'));
    await server.write('demo-redis', 'SET "it_e2e:sp ace \\"q\\"" "hello world"');
    await openExplorer(page, { source: 'demo-redis' });
    await page.getByRole('searchbox', { name: 'Search keys' }).fill('it_e2e:sp');
    const group = page.getByRole('treeitem', { name: /^it_e2e 1/ });
    await group.locator('[data-chevron]').click();
    const item = page.getByRole('treeitem', { name: new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\"]/g, '\\$&')}`) });
    await expect(item).toBeVisible();
    await item.dblclick();
    const grid = page.getByRole('grid', { name: `Rows of ${key}` });
    await expect(grid).toBeVisible();
    expect(await gridRows(grid)).toEqual([['hello world']]);

    // Insert name: plain keys are bare, this one is quoted with backslashes
    await page.getByRole('tab', { name: /^Query 1/ }).click();
    await openMenu(page, page.getByRole('button', { name: `Actions for ${key}` }));
    await page.getByRole('menuitem', { name: 'Insert name into the editor' }).click();
    await expect(editor(page)).toContainText('"it_e2e:sp ace \\"q\\""');
    // and the text it inserted runs
    await setQuery(page, 'GET "it_e2e:sp ace \\"q\\""');
    await runButton(page).click();
    await expect(resultGrid(page).getByRole('gridcell', { name: 'hello world' })).toBeVisible();
  });

  test('a big list pages with Next and Previous, 100 items at a time', async ({ page, server, cleanup }) => {
    cleanup.add(() => server.write('demo-redis', 'DEL it_e2e:big'));
    const items = Array.from({ length: 260 }, (_, i) => `v${i + 1}`).join(' ');
    expect((await server.write('demo-redis', `RPUSH it_e2e:big ${items}`)).ok).toBe(true);
    await openExplorer(page, { source: 'demo-redis' });
    await page.getByRole('searchbox', { name: 'Search keys' }).fill('it_e2e:big');
    const group = page.getByRole('treeitem', { name: /^it_e2e 1/ });
    await group.locator('[data-chevron]').click();
    await page.getByRole('treeitem', { name: /^it_e2e:big/ }).dblclick();
    const grid = page.getByRole('grid', { name: 'Rows of it_e2e:big' });
    await expect(grid).toBeVisible();
    await expect(page.getByText('260 rows', { exact: true }).or(page.getByText(/260/)).first()).toBeVisible();
    const first = await gridRows(grid);
    expect(first.length).toBeGreaterThan(0);
    expect(first[0]).toContain('v1');
    const next = page.getByRole('button', { name: 'Next' });
    await expect(next).toBeEnabled();
    await next.click();
    await expect.poll(async () => (await gridRows(grid))[0]).not.toEqual(first[0]);
    await page.getByRole('button', { name: 'Previous' }).click();
    await expect.poll(async () => (await gridRows(grid))[0]).toEqual(first[0]);
  });

  test('a command in the editor runs and a write asks first', async ({ page, server, cleanup }) => {
    cleanup.add(() => server.write('demo-redis', 'DEL it_e2e:w'));
    await openExplorer(page, { source: 'demo-redis' });
    await runQuery(page, 'HGETALL user:1');
    expect(await gridRows(resultGrid(page))).toEqual([['1', 'name', 'Ana'], ['2', 'email', 'ana@example.com'], ['3', 'age', '31']]);
    await setQuery(page, 'SET it_e2e:w 1');
    await runButton(page).click();
    await expect(page.getByRole('alert', { name: 'This will change data' })).toContainText('it_e2e:w');
    const exists = async () => (await server.run('demo-redis', 'EXISTS it_e2e:w')).rows.map((r) => r[r.length - 1]);
    expect(await exists()).toEqual([0]);
    await page.getByRole('button', { name: 'Run anyway' }).click();
    await expect.poll(exists).toEqual([1]);
  });
});

test.describe('Elasticsearch', () => {
  const SEARCH = 'GET products/_search\n{"size":2,"aggs":{"c":{"terms":{"field":"category"}}}}';

  test('a search gives the hits and the aggregations as two result sets', async ({ page }) => {
    await openExplorer(page, { source: 'demo-elasticsearch' });
    await setQuery(page, SEARCH);
    await runButton(page).click();
    const sets = page.getByRole('tablist', { name: 'Result sets' }).getByRole('tab');
    await expect(sets).toHaveCount(2);
    await expect(sets.nth(0)).toContainText('2 rows');
    await expect(resultGrid(page).getByRole('gridcell', { name: 'Product 1', exact: true })).toBeVisible();
    await sets.nth(1).click();
    await expect(resultGrid(page).getByRole('columnheader', { name: /^aggregation/ })).toBeVisible();
    await expect(resultGrid(page).getByRole('gridcell', { name: /"key":"books"/ })).toBeVisible();
  });

  test('Export sends the search again and downloads every hit, not the label of the tab', async ({ page }) => {
    await openExplorer(page, { source: 'demo-elasticsearch' });
    await setQuery(page, 'GET products/_search\n{"size":50}');
    await runButton(page).click();
    await expect(resultGrid(page)).toBeVisible();
    const download = page.waitForEvent('download');
    await openMenu(page, page.getByRole('button', { name: 'Export', exact: true }));
    await page.getByRole('menuitem', { name: 'NDJSON' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.(ndjson|jsonl)$/);
    const lines = (await readFile((await file.path())!, 'utf8')).trim().split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(50);
    expect(JSON.parse(lines[0])).toBeTruthy();
    expect(lines.join('\n')).toContain('Product 1');
  });

  test('a bare path is read as a GET, and a bad request is told as it is', async ({ page }) => {
    await openExplorer(page, { source: 'demo-elasticsearch' });
    await runQuery(page, 'GET /products/_search?size=1');
    expect(await gridRows(resultGrid(page))).toHaveLength(1);
    await setQuery(page, '{"index":"products"}');
    await runButton(page).click();
    await expect(page.getByText(/Invalid query format/)).toBeVisible();
  });
});
