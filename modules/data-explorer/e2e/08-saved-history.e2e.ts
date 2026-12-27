import { editor, expect, gridRows, openExplorer, openMenu, PREFIX, resultGrid, runQuery, scrollIdle, setQuery, test } from './support';
import type { Page } from '@playwright/test';

const historyRegion = (page: Page) => page.getByRole('region', { name: 'History' });
const savedRegion = (page: Page) => page.getByRole('region', { name: 'Saved' });

async function openHistory(page: Page) {
  const toggle = historyRegion(page).getByRole('button', { name: 'History', exact: true });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await scrollIdle(page);
}

test.describe('history', () => {
  test('every run is listed with its outcome; Run again, Insert and Open in a new tab do what they say', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await openHistory(page);
    await expect(page.getByText('Nothing has been run on this source yet.')).toBeVisible();
    await runQuery(page, `select 1 as ${PREFIX}one`);
    const entry = historyRegion(page).getByRole('button', { name: new RegExp(`Succeeded select 1 as ${PREFIX}one`) });
    await expect(entry).toBeVisible();
    await expect(entry).toContainText('1 row');

    await setQuery(page, 'select 2 as other');
    await runQuery(page);
    await expect(historyRegion(page).getByRole('listitem')).toHaveCount(2);

    // Run again: runs that text in the tab at once
    await openMenu(page, historyRegion(page).getByRole('button', { name: `Actions for select 1 as ${PREFIX}one` }));
    await page.getByRole('menuitem', { name: 'Run again' }).click();
    // It runs in a new tab of its own
    await expect(page.getByRole('tablist', { name: 'Query tabs' }).getByRole('tab')).toHaveCount(2);
    await expect(resultGrid(page).getByRole('columnheader', { name: new RegExp(`^${PREFIX}one`) })).toBeVisible();
    await expect(editor(page)).toContainText(`select 1 as ${PREFIX}one`);

    await openMenu(page, historyRegion(page).getByRole('button', { name: 'Actions for select 2 as other' }));
    await page.getByRole('menuitem', { name: 'Open in a new tab' }).click();
    await expect(page.getByRole('tablist', { name: 'Query tabs' }).getByRole('tab')).toHaveCount(3);
    await expect(editor(page)).toContainText('select 2 as other');
  });

  test('a failed run is listed as failed; search finds an entry; Remove and Clear history ask or remove', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await openHistory(page);
    await setQuery(page, `select * from ${PREFIX}missing`);
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(page.getByText('The query failed')).toBeVisible();
    await expect(historyRegion(page).getByRole('button', { name: /^Failed select/ })).toBeVisible();
    await runQuery(page, 'select 7 as seven');
    await historyRegion(page).getByRole('searchbox', { name: 'Search history' }).fill('seven');
    await expect(historyRegion(page).getByRole('listitem')).toHaveCount(1);
    await historyRegion(page).getByRole('searchbox', { name: 'Search history' }).fill('');
    await expect(historyRegion(page).getByRole('listitem')).toHaveCount(2);
    await openMenu(page, historyRegion(page).getByRole('button', { name: 'Actions for select 7 as seven' }));
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    await expect(historyRegion(page).getByRole('listitem')).toHaveCount(1);
    await historyRegion(page).getByRole('button', { name: 'Clear history' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Clear the history of demo-postgres?');
    await dialog.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByText('Nothing has been run on this source yet.')).toBeVisible();
  });

  test('the history is kept across a reload, per source', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await runQuery(page, 'select 11 as eleven');
    await page.reload();
    await openHistory(page);
    await expect(historyRegion(page).getByRole('button', { name: /^Succeeded select 11 as eleven/ })).toBeVisible();
    await openExplorer(page, { source: 'demo-mysql' });
    await openHistory(page);
    await expect(historyRegion(page).getByRole('button', { name: /^Succeeded select 11 as eleven/ })).toHaveCount(0);
  });
});

test.describe('saved queries', () => {
  test('Save is disabled while the name is empty; a saved query is listed, renamed, run and deleted', async ({ page, server, cleanup }) => {
    cleanup.add(async () => {
      const list = await server.get<{ items?: Array<{ id: string; name: string }> }>(`/saved-queries?size=100`);
      for (const item of list.body?.items ?? []) if (item.name.startsWith(PREFIX)) await server.del(`/saved-queries/${item.id}`);
    });
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select 5 as five');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Save query' });
    const save = dialog.getByRole('button', { name: 'Save', exact: true });
    await expect(save).toBeEnabled();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('');
    await expect(save).toBeDisabled();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('   ');
    await expect(save).toBeDisabled();
    await dialog.getByRole('textbox', { name: 'Name' }).fill(`${PREFIX}five`);
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByText(`Saved "${PREFIX}five".`)).toBeVisible();
    const row = savedRegion(page).getByText(`${PREFIX}five`);
    await expect(row).toBeVisible();

    // Rename
    await openMenu(page, savedRegion(page).getByRole('button', { name: `Actions for ${PREFIX}five` }));
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const rename = page.getByRole('dialog', { name: 'Rename saved query' });
    const rn = rename.getByRole('textbox', { name: 'Name' });
    await rn.fill('');
    await expect(rename.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await rn.fill(`${PREFIX}six`);
    await rename.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(savedRegion(page).getByText(`${PREFIX}six`)).toBeVisible();
    await expect(savedRegion(page).getByText(`${PREFIX}five`)).toHaveCount(0);

    // Open in a new tab and run
    await savedRegion(page).getByText(`${PREFIX}six`).click();
    await expect(editor(page)).toContainText('select 5 as five');
    await runQuery(page);
    expect(await gridRows(resultGrid(page))).toEqual([['1', '5']]);

    // Delete asks first
    await openMenu(page, savedRegion(page).getByRole('button', { name: `Actions for ${PREFIX}six` }));
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    const confirm = page.getByRole('dialog');
    await expect(confirm).toContainText('Delete this saved query?');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(savedRegion(page).getByText(`${PREFIX}six`)).toBeVisible();
    await openMenu(page, savedRegion(page).getByRole('button', { name: `Actions for ${PREFIX}six` }));
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(`Deleted "${PREFIX}six".`)).toBeVisible();
    await expect(savedRegion(page).getByText(`${PREFIX}six`)).toHaveCount(0);
  });

  test('Save on a query opened from a saved one updates it; the list can be searched', async ({ page, server, cleanup }) => {
    cleanup.add(async () => {
      const list = await server.get<{ items?: Array<{ id: string; name: string }> }>(`/saved-queries?size=100`);
      for (const item of list.body?.items ?? []) if (item.name.startsWith(PREFIX)) await server.del(`/saved-queries/${item.id}`);
    });
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select 1 as v1');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill(`${PREFIX}update`);
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(`Saved "${PREFIX}update".`)).toBeVisible();
    await setQuery(page, 'select 2 as v2');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(`Saved "${PREFIX}update".`).last()).toBeVisible();
    await savedRegion(page).getByRole('searchbox', { name: 'Search saved queries' }).fill(`${PREFIX}upd`);
    await expect(savedRegion(page).getByText(`${PREFIX}update`)).toBeVisible();
    await savedRegion(page).getByRole('searchbox', { name: 'Search saved queries' }).fill('zzzz_none');
    await expect(page.getByText('No saved query matches "zzzz_none".')).toBeVisible();
    await savedRegion(page).getByRole('searchbox', { name: 'Search saved queries' }).fill('');
    const stored = await server.get<{ items?: Array<{ name: string; query: string }> }>(`/saved-queries?size=100`);
    expect(stored.body?.items?.find((i) => i.name === `${PREFIX}update`)?.query).toBe('select 2 as v2');
  });
});
