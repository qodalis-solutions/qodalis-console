import { BASE_URL, PAGE_PATH, PASSWORD, USER } from './env';
import { expect, test } from './support';

// These specs sign in themselves: no saved session
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('sign-in and loading', () => {
  test('a visitor is sent to the sign-in page, a wrong password is refused, the right one opens the page', async ({ page }) => {
    await page.goto(`${BASE_URL}${PAGE_PATH}`);
    await expect(page).toHaveURL(/\/login/);
    await page.locator('input[name=username]').fill(USER);
    await page.locator('input[name=password]').fill('not-the-password');
    await page.locator('button[type=submit]').click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('alert').or(page.getByText(/invalid|incorrect|wrong|failed|denied/i)).first()).toBeVisible();

    await page.locator('input[name=password]').fill(PASSWORD);
    await page.locator('button[type=submit]').click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto(`${BASE_URL}${PAGE_PATH}`);
    await expect(page.getByRole('heading', { name: 'Data explorer', level: 2 })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Data explorer workbench' })).toBeVisible();
  });

  test('the page lists the six sources and opens one tab with an empty editor', async ({ page }) => {
    await page.goto(`${BASE_URL}/qcli/admin/login`);
    await page.locator('input[name=username]').fill(USER);
    await page.locator('input[name=password]').fill(PASSWORD);
    await page.locator('button[type=submit]').click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto(`${BASE_URL}${PAGE_PATH}`);
    await expect(page.getByText('6 data sources')).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(1);
    await expect(page.getByRole('textbox', { name: 'Query' })).toBeVisible();
    const picker = page.getByRole('combobox', { name: 'Source' });
    await picker.click();
    const names = ['demo-sqlite', 'demo-postgres', 'demo-mysql', 'demo-mongo', 'demo-redis', 'demo-elasticsearch'];
    for (const name of names) await expect(page.getByRole('option', { name })).toBeVisible();
    await page.keyboard.press('Escape');
    // Every request of the page went out with a session: no 401 or 403 while loading
    const failures: string[] = [];
    page.on('response', (res) => { if ([401, 403, 500].includes(res.status()) && res.url().includes('/api/')) failures.push(`${res.status()} ${res.url()}`); });
    await page.reload();
    await expect(page.getByRole('group', { name: 'Data explorer workbench' })).toBeVisible();
    expect(failures).toEqual([]);
  });

  test('a source the link names that does not exist gives one notice', async ({ page }) => {
    await page.goto(`${BASE_URL}/qcli/admin/login`);
    await page.locator('input[name=username]').fill(USER);
    await page.locator('input[name=password]').fill(PASSWORD);
    await page.locator('button[type=submit]').click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto(`${BASE_URL}${PAGE_PATH}?source=it_e2e_missing`);
    await expect(page.getByText('The link names a source this server does not have: it_e2e_missing.')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Source' })).toBeVisible();
  });
});
