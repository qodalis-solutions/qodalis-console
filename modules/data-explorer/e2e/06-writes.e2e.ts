import { editor, expect, gridRows, openExplorer, pickSource, resultGrid, runButton, runQuery, setQuery, test } from './support';

const confirmCard = (page: import('@playwright/test').Page) => page.getByRole('alert', { name: 'This will change data' });

test.describe('writes', () => {
  test('PostgreSQL: a write asks first, shows the statement, runs only after "Run anyway"', async ({ page, server, cleanup }) => {
    cleanup.add(() => server.write('demo-postgres', 'DROP TABLE IF EXISTS it_e2e_w1'));
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'create table it_e2e_w1 (id int, label text)');
    await runButton(page).click();
    await expect(confirmCard(page)).toBeVisible();
    await expect(confirmCard(page)).toContainText('Schema change');
    await expect(confirmCard(page)).toContainText('on it_e2e_w1');
    await expect(confirmCard(page)).toContainText('create table it_e2e_w1 (id int, label text)');
    // Nothing ran yet
    expect((await server.run('demo-postgres', "select to_regclass('it_e2e_w1') as t")).rows).toEqual([[null]]);

    await confirmCard(page).getByRole('button', { name: 'Run anyway' }).click();
    await expect(confirmCard(page)).toHaveCount(0);
    await expect.poll(async () => (await server.run('demo-postgres', "select to_regclass('it_e2e_w1')::text as t")).rows).toEqual([['it_e2e_w1']]);

    // An insert says how many rows it will touch, and then how many it did
    await runQuery(page, "insert into it_e2e_w1 values (1, 'a'), (2, 'b')").catch(() => undefined);
    await expect(confirmCard(page)).toContainText('Insert');
    await confirmCard(page).getByRole('button', { name: 'Run anyway' }).click();
    await expect(page.getByText('2 rows affected')).toBeVisible();
    expect((await server.run('demo-postgres', 'select count(*) as n from it_e2e_w1')).rows).toEqual([[2]]);
  });

  test('Cancel on the question runs nothing; editing the text withdraws the question', async ({ page, server, cleanup }) => {
    cleanup.add(() => server.write('demo-postgres', 'DROP TABLE IF EXISTS it_e2e_w2'));
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'create table it_e2e_w2 (id int)');
    await runButton(page).click();
    await expect(confirmCard(page)).toBeVisible();
    await confirmCard(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(confirmCard(page)).toHaveCount(0);
    expect((await server.run('demo-postgres', "select to_regclass('it_e2e_w2') as t")).rows).toEqual([[null]]);

    await runButton(page).click();
    await expect(confirmCard(page)).toBeVisible();
    await editor(page).click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.insertText(' ');
    await page.keyboard.press('Escape');
    await expect(confirmCard(page)).toHaveCount(0);
    expect((await server.run('demo-postgres', "select to_regclass('it_e2e_w2') as t")).rows).toEqual([[null]]);
  });

  test('MySQL asks the same, and a delete names its table', async ({ page, server, cleanup }) => {
    cleanup.add(() => server.write('demo-mysql', 'DROP TABLE IF EXISTS it_e2e_m1'));
    await server.write('demo-mysql', 'CREATE TABLE it_e2e_m1 (id INT)');
    await server.write('demo-mysql', 'INSERT INTO it_e2e_m1 VALUES (1), (2), (3)');
    await openExplorer(page, { source: 'demo-mysql' });
    await setQuery(page, 'delete from it_e2e_m1 where id > 1');
    await runButton(page).click();
    await expect(confirmCard(page)).toBeVisible();
    await expect(confirmCard(page)).toContainText('Delete');
    await expect(confirmCard(page)).toContainText('it_e2e_m1');
    await confirmCard(page).getByRole('button', { name: 'Run anyway' }).click();
    await expect(page.getByText('2 rows affected')).toBeVisible();
    expect((await server.run('demo-mysql', 'select count(*) as n from it_e2e_m1')).rows).toEqual([[1]]);
  });

  test('a read never asks', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, 'select 1 as one');
    await expect(confirmCard(page)).toHaveCount(0);
  });

  test('demo-sqlite refuses a write at once, with the reason, and offers no "Run anyway"', async ({ page }) => {
    await openExplorer(page, { source: 'demo-sqlite' });
    await expect(page.getByText('This source is read-only: the server refuses queries that change data.')).toBeVisible();
    await setQuery(page, "update customers set name = 'x' where id = 1");
    await runButton(page).click();
    await expect(page.getByRole('alert').getByText('This source is read-only')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Run anyway' })).toHaveCount(0);
    await expect(resultGrid(page)).toHaveCount(0);
    await pickSource(page, 'demo-sqlite');
    await runQuery(page, 'select name from customers where id = 1');
    expect(await gridRows(resultGrid(page))).toEqual([['1', 'Customer 1']]);
  });
});
