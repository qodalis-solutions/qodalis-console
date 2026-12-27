import { editor, expect, gridRows, MOD, openExplorer, pickSource, resultGrid, runButton, runQuery, setQuery, test } from './support';

test.describe('running a query', () => {
  test('Run shows the rows, their count and time; an error shows its message and nothing else', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, 'select id, name from customers order by id limit 5');
    await expect(page.getByRole('status').getByText('5 rows')).toBeVisible();
    expect(await gridRows(resultGrid(page))).toEqual([['1', '1', 'Customer 1'], ['2', '2', 'Customer 2'], ['3', '3', 'Customer 3'], ['4', '4', 'Customer 4'], ['5', '5', 'Customer 5']]);

    await setQuery(page, 'select * from it_e2e_does_not_exist');
    await runButton(page).click();
    await expect(page.getByText('The query failed')).toBeVisible();
    await expect(page.getByText(/does not exist/)).toBeVisible();
    await expect(resultGrid(page)).toHaveCount(0);
  });

  test('Mod+Enter runs from the editor, several result sets get one sub-tab each', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select 1 as a;\nselect 2 as b;');
    await editor(page).press(`${MOD}+Enter`);
    await expect(page.getByRole('tablist', { name: 'Result sets' }).getByRole('tab')).toHaveCount(2);
    await expect(resultGrid(page)).toBeVisible();
    expect(await gridRows(resultGrid(page))).toEqual([['1', '1']]);
    await page.getByRole('tablist', { name: 'Result sets' }).getByRole('tab').nth(1).click();
    expect(await gridRows(resultGrid(page))).toEqual([['1', '2']]);
    await page.getByRole('tab', { name: 'Messages' }).click();
    await expect(page.getByText('Statement 1')).toBeVisible();
    await expect(page.getByText('Statement 2')).toBeVisible();
  });

  test('Run statement runs the one under the cursor: the second of three', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select 1 as one;\nselect 2 as two;\nselect 3 as three;');
    await editor(page).click();
    await page.keyboard.press(`${MOD}+Home`);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press(`${MOD}+Shift+Enter`);
    await expect(resultGrid(page)).toBeVisible();
    await expect(resultGrid(page).getByRole('columnheader', { name: /^two/ })).toBeVisible();
    expect(await gridRows(resultGrid(page))).toEqual([['1', '2']]);
    // Moving the cursor to the third and running again gives the third
    await editor(page).click();
    await page.keyboard.press(`${MOD}+End`);
    await page.keyboard.press(`${MOD}+Shift+Enter`);
    await expect(resultGrid(page).getByRole('columnheader', { name: /^three/ })).toBeVisible();
  });

  test('a selection runs alone, and the button says so', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select 1 as one;\nselect 2 as two;');
    await editor(page).click();
    await page.keyboard.press(`${MOD}+Home`);
    await page.keyboard.press('Shift+End');
    await expect(page.getByRole('button', { name: 'Run selection' })).toBeVisible();
    await page.getByRole('button', { name: 'Run selection' }).click();
    await expect(resultGrid(page).getByRole('columnheader', { name: /^one/ })).toBeVisible();
    await expect(resultGrid(page).getByRole('columnheader', { name: /^two/ })).toHaveCount(0);
  });

  test('Explain shows the plan in its own tab, as a tree and raw', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select * from customers where id = 1');
    await page.getByRole('button', { name: 'Explain' }).click();
    const plan = page.getByRole('tab', { name: 'Plan' });
    await expect(plan).toBeVisible();
    await expect(plan).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(/Scan/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Raw' }).click();
    await expect(page.getByText(/Plan/).first()).toBeVisible();
  });

  test('Format sets the keywords out on their own lines; a MySQL literal with an escaped quote and the word "and" stays as written', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select id,name from customers where id=1 and name=\'x\' order by id');
    await page.getByRole('button', { name: 'Format' }).click();
    await expect.poll(async () => (await editor(page).innerText()).split('\n').length).toBeGreaterThan(2);

    await pickSource(page, 'demo-mysql');
    const literal = "'it\\'s a and b'";
    const text = `select ${literal} as s`;
    await setQuery(page, text);
    await page.getByRole('button', { name: 'Format' }).click();
    // The literal is one token: never split, upper-cased or re-quoted
    await expect.poll(async () => (await editor(page).innerText()).replace(/\s+/g, ' ')).toContain(literal);
    // And it still runs to the same text
    await runButton(page).click();
    await expect(resultGrid(page)).toBeVisible();
    expect(await gridRows(resultGrid(page))).toEqual([['1', "it's a and b"]]);
  });

  test('Cancel stops a slow PostgreSQL query and the tab is usable again', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select pg_sleep(60)');
    await runButton(page).click();
    // The server cannot tell that a function call only waits: it asks before it runs
    await page.getByRole('button', { name: 'Run anyway' }).click();
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
    await expect(cancel).toBeVisible();
    await expect(page.getByRole('timer')).toBeVisible();
    await cancel.click();
    await expect(page.getByText('Cancelled')).toBeVisible();
    await expect(cancel).toHaveCount(0);
    await runQuery(page, 'select 1 as ok');
    expect(await gridRows(resultGrid(page))).toEqual([['1', '1']]);
  });

  test('Escape cancels the running query', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select pg_sleep(60)');
    await runButton(page).click();
    await page.getByRole('button', { name: 'Run anyway' }).click();
    await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Cancelled')).toBeVisible();
  });
});
