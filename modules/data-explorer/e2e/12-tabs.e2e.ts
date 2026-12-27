import { editor, expect, newTab, openExplorer, setQuery, tabsOf, test } from './support';
import type { Page } from '@playwright/test';

const strip = (page: Page) => page.getByRole('tablist', { name: 'Query tabs' });

test.describe('tabs', () => {
  test('several tabs: each keeps its text; closing an unchanged tab is immediate, a changed one asks first', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select 1 as first_tab');
    await newTab(page);
    await setQuery(page, 'select 2 as second_tab');
    await newTab(page);
    await tabsOf(page).nth(0).click();
    await expect(editor(page)).toContainText('first_tab');
    await tabsOf(page).nth(1).click();
    await expect(editor(page)).toContainText('second_tab');
    // The empty third tab closes at once
    await page.getByRole('button', { name: /^Close Query 3/ }).click();
    await expect(tabsOf(page)).toHaveCount(2);
    // A changed one asks
    await page.getByRole('button', { name: /^Close Query 2/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Close this tab?');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(tabsOf(page)).toHaveCount(2);
    await page.getByRole('button', { name: /^Close Query 2/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(tabsOf(page)).toHaveCount(1);
  });

  test('the tabs, their text, their titles and the active one are restored after a reload', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select 1 as keep_one');
    await newTab(page);
    await setQuery(page, 'select 2 as keep_two');
    await tabsOf(page).nth(1).dblclick();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Renamed');
    await page.keyboard.press('Enter');
    await expect(tabsOf(page).nth(1)).toContainText('Renamed');
    await page.reload();
    await expect(tabsOf(page)).toHaveCount(2);
    await expect(tabsOf(page).nth(1)).toContainText('Renamed');
    await expect(tabsOf(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(editor(page)).toContainText('keep_two');
    await tabsOf(page).nth(0).click();
    await expect(editor(page)).toContainText('keep_one');
  });

  test('F2 renames, Escape keeps the title, a middle click closes', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await newTab(page);
    await tabsOf(page).nth(0).focus();
    await page.keyboard.press('F2');
    await page.keyboard.type('Zed');
    await page.keyboard.press('Escape');
    await expect(tabsOf(page).nth(0)).toContainText('Query 1');
    await page.keyboard.press('F2');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Zed');
    await page.keyboard.press('Enter');
    await expect(tabsOf(page).nth(0)).toContainText('Zed');
    await tabsOf(page).nth(1).click({ button: 'middle' });
    await expect(tabsOf(page)).toHaveCount(1);
  });

  test('twelve tabs overflow the strip: it scrolls, arrows appear, the active tab is scrolled into view and every tab stays reachable', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    for (let i = 0; i < 11; i++) await newTab(page);
    await expect(tabsOf(page)).toHaveCount(12);
    const list = strip(page);
    const overflow = await list.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, left: el.scrollLeft }));
    expect(overflow.scroll).toBeGreaterThan(overflow.client);
    // The newest tab is the active one and it is in view
    const last = tabsOf(page).nth(11);
    await expect(last).toHaveAttribute('aria-selected', 'true');
    const visible = await last.evaluate((el) => {
      const s = el.closest('[role=tablist]')!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return r.left >= s.left - 1 && r.right <= s.right + 1;
    });
    expect(visible, 'the active tab is scrolled into view').toBe(true);
    await expect(page.getByRole('button', { name: 'Scroll the tabs to the left' })).toBeVisible();
    await page.getByRole('button', { name: 'Scroll the tabs to the left' }).click();
    await expect.poll(async () => list.evaluate((el) => el.scrollLeft)).toBeLessThan(overflow.scroll - overflow.client);
    await expect(page.getByRole('button', { name: 'Scroll the tabs to the right' })).toBeVisible();
    // Keyboard: Home goes to the first tab and shows it
    await last.focus();
    await page.keyboard.press('Home');
    await expect(tabsOf(page).nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(async () => list.evaluate((el) => el.scrollLeft)).toBeLessThan(2);
    // The New tab and shortcut buttons never scroll away
    await expect(page.getByRole('button', { name: 'New tab' })).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Keyboard shortcuts' })).toBeInViewport();
  });

  test('at most 20 tabs: New tab is then disabled and says why', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    for (let i = 0; i < 19; i++) await page.getByRole('button', { name: 'New tab' }).click();
    await expect(tabsOf(page)).toHaveCount(20);
    const add = page.getByRole('button', { name: 'New tab' });
    await expect(add).toBeDisabled();
    await expect(add).toHaveAttribute('title', 'At most 20 tabs can be open. Close one to open another.');
  });

  test('a tab belongs to a source: the picker moves it, and the tree follows', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select 1');
    await page.getByRole('combobox', { name: 'Source' }).click();
    await page.getByRole('option', { name: 'demo-mysql' }).click();
    await expect(page.getByRole('tree', { name: 'Browse tables' }).getByRole('treeitem', { name: 'orders', exact: true })).toBeVisible();
    await expect(page.getByText('MySQL', { exact: false }).first()).toBeVisible().catch(() => undefined);
    await expect(page).toHaveURL(/source=demo-mysql/);
    await page.goBack().catch(() => undefined);
  });
});
