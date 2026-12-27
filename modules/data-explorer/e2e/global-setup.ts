import { chromium } from '@playwright/test';
import { BASE_URL, PASSWORD, STATE_FILE, USER } from './env';

/** Signs in once through the sign-in page and keeps the session for the specs (the sign-in spec signs in on its own). */
export default async function globalSetup(): Promise<void> {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${BASE_URL}/qcli/admin/login`);
    await page.locator('input[name=username]').fill(USER);
    await page.locator('input[name=password]').fill(PASSWORD);
    await page.locator('button[type=submit]').click();
    await page.waitForURL((url) => !url.pathname.endsWith('/login'));
    await context.storageState({ path: STATE_FILE });
  } finally {
    await browser.close();
  }
}
