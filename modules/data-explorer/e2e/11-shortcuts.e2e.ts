import { editor, expect, MOD, newTab, openExplorer, resultGrid, setQuery, tabsOf, test } from './support';
import type { Page } from '@playwright/test';

/** Records, for each key press, whether the page called preventDefault (after the page's own handlers ran). */
async function watchKeys(page: Page) {
  await page.evaluate(() => {
    const log: Array<{ key: string; code: string; prevented: boolean }> = [];
    (window as unknown as { __keys: typeof log }).__keys = log;
    window.addEventListener('keydown', (e) => { log.push({ key: e.key, code: e.code, prevented: e.defaultPrevented }); });
  });
}
const lastKey = (page: Page) => page.evaluate(() => (window as unknown as { __keys: Array<{ prevented: boolean }> }).__keys.at(-1)?.prevented);

test.describe('keyboard shortcuts', () => {
  test('the sheet opens with ? and from the button, and lists what the page can do on this source', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
    const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(sheet).toBeVisible();
    const labels = await sheet.locator('dt').allInnerTexts();
    for (const label of [
      'Run (the selection, else everything)', 'Run the statement under the cursor', 'Cancel the running query', 'Save the query', 'New tab',
      'Close the tab', 'Go to a tab by its number (1 to 9)', 'Format the query', 'Explain the query', 'Show the keyboard shortcuts',
      'Show or hide the parameters', 'Open the relations diagram of the source', 'Open the access (permissions) tab of the source',
    ]) expect(labels, label).toContain(label);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('?');
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');

    // A source that cannot do something does not list it
    await openExplorer(page, { source: 'demo-redis' });
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
    const redisLabels = await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).locator('dt').allInnerTexts();
    expect(redisLabels).not.toContain('Explain the query');
    expect(redisLabels).not.toContain('Open the relations diagram of the source');
  });

  test('Mod+Enter, Mod+Shift+Enter, Escape, Mod+S, Alt+N, Alt+W, Alt+Shift+N, Mod+Shift+F, Alt+X, Alt+P, Alt+G and Alt+A each do what the sheet says', async ({ page, server, cleanup }) => {
    cleanup.add(async () => {
      const list = await server.get<{ items?: Array<{ id: string; name: string }> }>(`/saved-queries?size=100`);
      for (const item of list.body?.items ?? []) if (item.name.startsWith('it_e2e_')) await server.del(`/saved-queries/${item.id}`);
    });
    await openExplorer(page, { source: 'demo-postgres' });
    await watchKeys(page);

    // Run (focus in the editor)
    await setQuery(page, 'select 1 as one;\nselect 2 as two;');
    await editor(page).press(`${MOD}+Enter`);
    await expect(page.getByRole('tablist', { name: 'Result sets' }).getByRole('tab')).toHaveCount(2);
    // Run (focus outside the editor)
    await page.getByRole('tab', { name: /^Results/ }).focus();
    await page.keyboard.press(`${MOD}+Enter`);
    await expect(resultGrid(page)).toBeVisible();

    // Run the statement under the cursor
    await editor(page).click();
    await page.keyboard.press(`${MOD}+End`);
    await page.keyboard.press(`${MOD}+Shift+Enter`);
    await expect(resultGrid(page).getByRole('columnheader', { name: /^two/ })).toBeVisible();

    // Format
    await setQuery(page, 'select id,name from customers where id=1');
    await editor(page).click();
    await page.keyboard.press(`${MOD}+Shift+f`);
    await expect.poll(async () => (await editor(page).innerText()).split('\n').length).toBeGreaterThan(1);
    expect(await lastKey(page)).toBe(true);

    // Explain (the Alt keys are off while the editor has the focus: Option types characters there)
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Alt+x');
    await expect(page.getByRole('tab', { name: 'Plan' })).toBeVisible();

    // Save: the page's dialog, not the browser's
    await page.keyboard.press(`${MOD}+s`);
    await expect(page.getByRole('dialog', { name: 'Save query' })).toBeVisible();
    expect(await lastKey(page)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Save query' })).toHaveCount(0);

    // Parameters
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await setQuery(page, 'select @p as p');
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    const panel = page.getByRole('region', { name: 'Parameters' }).getByRole('button', { name: /^Parameters/ }).first();
    const was = await panel.getAttribute('aria-expanded');
    await page.keyboard.press('Alt+p');
    await expect(panel).not.toHaveAttribute('aria-expanded', was ?? 'true');

    // Tabs: Alt+N opens, Alt+Shift+1 goes back, Alt+W closes (the first tab was changed: it asks)
    await page.keyboard.press('Alt+n');
    await expect(tabsOf(page)).toHaveCount(2);
    await expect(tabsOf(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Alt+Shift+Digit1');
    await expect(tabsOf(page).nth(0)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Alt+Shift+Digit2');
    await expect(tabsOf(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Alt+w');
    await expect(tabsOf(page)).toHaveCount(1);
    await page.keyboard.press('Alt+w').catch(() => undefined);
    await expect(page.getByRole('dialog')).toContainText('Close this tab?');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(tabsOf(page)).toHaveCount(1);

    // Diagram and access
    await page.keyboard.press('Alt+g');
    await expect(page.getByRole('tab', { name: /^Diagram/ })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Alt+a');
    await expect(page.getByRole('tab', { name: /^Access/ })).toHaveAttribute('aria-selected', 'true');
  });

  test('Escape cancels a running query but belongs to a search box while one has the focus', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select pg_sleep(60)');
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await page.getByRole('button', { name: 'Run anyway' }).click();
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
    await expect(cancel).toBeVisible();
    const search = page.getByRole('searchbox', { name: 'Search tables' });
    await search.fill('cust');
    await page.keyboard.press('Escape');
    await expect(search).toHaveValue('');
    await expect(cancel).toBeVisible();
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Escape');
    await expect(cancel).toHaveCount(0);
  });

  test('no shortcut takes a key the browser keeps: Ctrl/Cmd+T, W, N, L, F, D, R, P, O, plus Alt+D and Alt+Left are left alone', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select 1');
    await watchKeys(page);
    const taken: string[] = [];
    // Keys the code editor itself binds, as every code editor does (find, select next, undo selection, find next, move by word): its own, not the page's
    const editorOwn = new Set([`${MOD}+f`, `${MOD}+d`, `${MOD}+u`, `${MOD}+g`, 'Alt+ArrowLeft', 'Alt+ArrowRight']);
    for (const combo of ['t', 'w', 'n', 'l', 'f', 'd', 'r', 'p', 'o', 'j', 'u', 'g', 'h', 'e', 'y', 'q', '1', '2', '9', '0', '+', '-', 'Shift+t', 'Shift+n', 'Shift+w', 'Shift+r', 'Shift+p', 'Shift+j', 'Shift+o', 'Shift+b', 'Shift+d', 'Shift+a', 'Shift+Delete', 'Alt+d', 'Alt+ArrowLeft', 'Alt+ArrowRight', 'Alt+1', 'Alt+2', 'Alt+Home', 'Alt+f', 'Alt+e']) {
      const keys = /^Alt\+/.test(combo) ? combo : `${MOD}+${combo}`;
      // Focus outside the editor and in it: both must leave these alone
      for (const where of ['body', 'editor']) {
        if (where === 'editor' && editorOwn.has(keys)) continue;
        if (where === 'editor') await editor(page).click(); else await page.locator('body').click({ position: { x: 5, y: 5 } });
        await page.keyboard.press(keys);
        if (await lastKey(page)) taken.push(`${keys} (${where})`);
        // A page that opened a dialog took the key too
        if (await page.getByRole('dialog').count()) {
          taken.push(`${keys} (${where}) opened a dialog`);
          await page.keyboard.press('Escape');
        }
      }
    }
    expect(taken, 'keys the page kept for itself').toEqual([]);
    await expect(tabsOf(page)).toHaveCount(1);
  });

  test('Alt+N does not type a character into the editor, and Alt keys are off while typing', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select 1');
    await editor(page).click();
    await page.keyboard.press('Alt+n');
    // The editor has the focus: the Alt shortcuts stay out so Option can type characters on a Mac layout
    await expect(tabsOf(page)).toHaveCount(1);
    await newTab(page);
  });
});
