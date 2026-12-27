import { expect, openExplorer, pickSource, test } from './support';

const tree = (page: import('@playwright/test').Page, things: string) => page.getByRole('tree', { name: `Browse ${things}` });

test.describe('the object tree', () => {
  test('PostgreSQL groups its tables by schema and says how many each holds', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    const t = tree(page, 'tables');
    await expect(t.getByRole('treeitem', { name: /^public \d+/ })).toBeVisible();
    await expect(t.getByRole('treeitem', { name: /^sales 1/ })).toBeVisible();
    // Tables sit one level under their schema; a view carries its badge
    await expect(t.getByRole('treeitem', { name: 'customers', exact: true })).toHaveAttribute('aria-level', '2');
    await expect(t.getByRole('treeitem', { name: 'orders', exact: true })).toHaveAttribute('aria-level', '2');
    await expect(t.getByRole('treeitem', { name: 'paid_orders view' })).toBeVisible();
    // A name with a space is one table
    await expect(t.getByRole('treeitem', { name: 'order items', exact: true })).toBeVisible();
    // A schema collapses and expands again
    const publicGroup = t.getByRole('treeitem', { name: /^public/ });
    await publicGroup.locator('[data-chevron]').click();
    await expect(publicGroup).toHaveAttribute('aria-expanded', 'false');
    await expect(t.getByRole('treeitem', { name: 'customers', exact: true })).toHaveCount(0);
    await publicGroup.locator('[data-chevron]').click();
    await expect(t.getByRole('treeitem', { name: 'customers', exact: true })).toBeVisible();
  });

  test('every source kind lists its own kind of object, in its own words', async ({ page }) => {
    await openExplorer(page, { source: 'demo-sqlite' });
    await expect(tree(page, 'tables').getByRole('treeitem', { name: 'customers', exact: true })).toBeVisible();
    await expect(tree(page, 'tables').getByRole('treeitem', { name: 'orders', exact: true })).toBeVisible();
    await expect(page.getByText('Read-only', { exact: true })).toBeVisible();

    await pickSource(page, 'demo-mysql');
    await expect(tree(page, 'tables').getByRole('treeitem', { name: 'customers', exact: true })).toBeVisible();
    await expect(tree(page, 'tables').getByRole('treeitem', { name: 'order items', exact: true })).toBeVisible();
    await expect(tree(page, 'tables').getByRole('treeitem', { name: 'orders', exact: true })).toBeVisible();

    await pickSource(page, 'demo-mongo');
    await expect(page.getByRole('searchbox', { name: 'Search collections' })).toBeVisible();
    await expect(tree(page, 'collections').getByRole('treeitem', { name: /^customers/ })).toBeVisible();
    await expect(tree(page, 'collections').getByRole('treeitem', { name: /^orders/ })).toBeVisible();

    await pickSource(page, 'demo-redis');
    await expect(page.getByRole('searchbox', { name: 'Search keys' })).toBeVisible();
    // A key without a colon is a leaf, keys that share a prefix before a colon are grouped under it
    for (const key of ['counter', 'greeting']) {
      await expect(tree(page, 'keys').getByRole('treeitem', { name: new RegExp(`^${key} `) })).toBeVisible();
    }
    const users = tree(page, 'keys').getByRole('treeitem', { name: 'user 2' });
    await expect(users).toHaveAttribute('aria-expanded', 'false');
    await users.locator('[data-chevron]').click();
    await expect(tree(page, 'keys').getByRole('treeitem', { name: 'user:1 hash' })).toHaveAttribute('aria-level', '2');
    await expect(tree(page, 'keys').getByRole('treeitem', { name: 'user:2 hash' })).toBeVisible();

    await pickSource(page, 'demo-elasticsearch');
    await expect(page.getByRole('searchbox', { name: 'Search indexes' })).toBeVisible();
    await expect(tree(page, 'indexes').getByRole('treeitem', { name: /^products/ })).toBeVisible();
    await expect(tree(page, 'indexes').getByRole('treeitem', { name: /^logs-2026/ })).toBeVisible();
  });

  test('the object menu offers what the source can do, and only that', async ({ page }) => {
    const menuOf = async (name: string) => {
      await page.getByRole('button', { name: `Actions for ${name}` }).click({ force: true });
      const menu = page.getByRole('menu', { name: `Actions for ${name}` });
      await expect(menu).toBeVisible();
      return (await menu.getByRole('menuitem').allInnerTexts()).map((s) => s.trim());
    };
    await openExplorer(page, { source: 'demo-postgres' });
    expect(await menuOf('customers')).toEqual(['Open table', 'Query', 'Count', 'Describe', 'Show in diagram', 'Copy name', 'Insert name into the editor']);
    await page.keyboard.press('Escape');
    await pickSource(page, 'demo-mongo');
    await expect(page.getByRole('treeitem', { name: /^customers/ })).toBeVisible();
    const mongo = await menuOf('customers');
    expect(mongo).toContain('Open collection');
    expect(mongo).not.toContain('Show in diagram');
    await page.keyboard.press('Escape');
    await pickSource(page, 'demo-redis');
    await expect(page.getByRole('treeitem', { name: /^counter/ })).toBeVisible();
    expect(await menuOf('counter')).toContain('Open key');
    await page.keyboard.press('Escape');
    await pickSource(page, 'demo-elasticsearch');
    await expect(page.getByRole('treeitem', { name: /^products/ })).toBeVisible();
    expect(await menuOf('products')).toContain('Open index');
  });

  test('Count answers with the number of rows, Describe lists the columns, Copy name and Insert name do what they say', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openExplorer(page, { source: 'demo-postgres' });
    await page.getByRole('button', { name: 'Actions for customers' }).click({ force: true });
    await page.getByRole('menuitem', { name: 'Count' }).click();
    await expect(page.getByText('customers: 250 rows')).toBeVisible();

    await page.getByRole('button', { name: 'Actions for customers' }).click({ force: true });
    await page.getByRole('menuitem', { name: 'Describe' }).click();
    const describe = page.getByRole('tabpanel', { name: 'customers', exact: true }).or(page.getByRole('dialog')).or(page.getByRole('complementary'));
    await expect(describe.getByText('created_at').first()).toBeVisible();
    await expect(describe.getByText('timestamptz').first()).toBeVisible();

    await page.getByRole('button', { name: 'Actions for customers' }).click({ force: true });
    await page.getByRole('menuitem', { name: 'Copy name' }).click();
    await expect(page.getByText('Copied "customers".')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('customers');

    await page.getByRole('tab', { name: /^Query 1/ }).click();
    await page.getByRole('button', { name: 'Actions for customers' }).click({ force: true });
    await page.getByRole('menuitem', { name: 'Insert name into the editor' }).click();
    await expect(page.getByRole('textbox', { name: 'Query' })).toContainText('customers');
  });

  test('an object opens to show its columns with their types and keys', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    const customers = tree(page, 'tables').getByRole('treeitem', { name: 'customers', exact: true });
    await customers.locator('[data-chevron]').click();
    await expect(customers).toHaveAttribute('aria-expanded', 'true');
    const group = tree(page, 'tables');
    await expect(group.getByText('balance').first()).toBeVisible();
    await expect(group.getByText('numeric').first()).toBeVisible();
    await customers.locator('[data-chevron]').click();
    await expect(customers).toHaveAttribute('aria-expanded', 'false');
  });

  test('the search narrows the tree on the server, says when nothing matches and clears', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    const search = page.getByRole('searchbox', { name: 'Search tables' });
    await search.fill('order');
    await expect(tree(page, 'tables').getByRole('treeitem', { name: 'customers', exact: true })).toHaveCount(0);
    await expect(tree(page, 'tables').getByRole('treeitem', { name: 'orders', exact: true })).toBeVisible();
    await expect(tree(page, 'tables').getByRole('treeitem', { name: 'order items', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/objectsq=order/);
    await search.fill('zzzz_nothing');
    await expect(page.getByText('No tables match "zzzz_nothing".')).toBeVisible();
    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(tree(page, 'tables').getByRole('treeitem', { name: 'customers', exact: true })).toBeVisible();
  });

  test('the search works on a Redis key with a colon and on an Elasticsearch index', async ({ page }) => {
    await openExplorer(page, { source: 'demo-redis' });
    await page.getByRole('searchbox', { name: 'Search keys' }).fill('user:');
    await expect(tree(page, 'keys').getByRole('treeitem', { name: /^user/ })).toBeVisible();
    await expect(tree(page, 'keys').getByRole('treeitem', { name: /^counter/ })).toHaveCount(0);
    await pickSource(page, 'demo-elasticsearch');
    await expect(tree(page, 'indexes').getByRole('treeitem', { name: /^logs-2026/ })).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search indexes' }).fill('prod');
    await expect(tree(page, 'indexes').getByRole('treeitem', { name: /^products/ })).toBeVisible();
    await expect(tree(page, 'indexes').getByRole('treeitem', { name: /^logs-2026/ })).toHaveCount(0);
  });

  test('the tree is reachable by keyboard: arrows move, Right opens, Enter opens the object, Shift+F10 the menu', async ({ page }) => {
    await openExplorer(page, { source: 'demo-sqlite' });
    const first = tree(page, 'tables').getByRole('treeitem', { name: 'customers', exact: true });
    await first.focus();
    await page.keyboard.press('ArrowDown');
    await expect(tree(page, 'tables').getByRole('treeitem', { name: 'orders', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(first).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(first).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(first).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem', { name: 'Open table' })).toBeVisible();
    await page.keyboard.press('Escape');
    await first.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', { name: 'customers', exact: true })).toBeVisible();
  });
});
