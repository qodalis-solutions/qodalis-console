import { PREFIX, expect, openExplorer, resultGrid, runButton, setQuery, test } from './support';

/**
 * Adding a data source from the page. Needs a live server whose demo-postgres source has a connection the page may use,
 * and an account with `data:admin` (the demo's root). The source is removed again at the end.
 */
test.describe('Adding a data source', () => {
  test('adds a source from the page and queries it', async ({ page, server, cleanup }) => {
    const name = `${PREFIX}added`;
    cleanup.add(() => server.del(`/admin/sources/${name}`));
    // The connection the demo's PostgreSQL source reads
    const demo = await server.get<{ connection: string }>('/admin/sources/demo-postgres');
    expect(demo.status).toBe(200);
    const connection = demo.body.connection;

    await openExplorer(page, { source: 'demo-sqlite' });
    await page.getByRole('combobox', { name: 'Source' }).click();
    await page.getByRole('option', { name: '+ Add data source…' }).click();

    const dialog = page.getByRole('dialog', { name: 'Add data source' });
    const create = dialog.getByRole('button', { name: 'Create' });
    await expect(create).toBeDisabled();
    // The defaults
    await expect(dialog.getByRole('checkbox', { name: 'Read-only' })).toBeChecked();
    await expect(dialog.getByLabel(/^Rows at most/)).toHaveValue('1000');
    await expect(dialog.getByLabel(/^Timeout/)).toHaveValue('30000');

    await dialog.getByLabel(/^Name/).fill(name);
    await dialog.getByRole('combobox', { name: /^Connection/ }).click();
    await page.getByRole('option', { name: connection, exact: true }).click();
    await expect(create).toBeEnabled();

    // Test opens the source before anything is saved
    await dialog.getByRole('button', { name: 'Test' }).click();
    await expect(dialog.getByRole('status')).toContainText('The data source opens.');

    await create.click();
    await expect(dialog).toBeHidden();
    // The new source is the current tab's
    await expect(page.getByRole('combobox', { name: 'Source' })).toContainText(name);

    await setQuery(page, 'SELECT COUNT(*) AS n FROM customers');
    await runButton(page).click();
    await expect(resultGrid(page).getByRole('gridcell', { name: '250', exact: true })).toBeVisible();

    // It is listed in Manage sources, editable (stored)
    await page.getByRole('combobox', { name: 'Source' }).click();
    await page.getByRole('option', { name: 'Manage sources…' }).click();
    const panel = page.getByRole('complementary', { name: 'Manage data sources' });
    await expect(panel.getByRole('button', { name: `Edit ${name}` })).toBeVisible();
  });
});
