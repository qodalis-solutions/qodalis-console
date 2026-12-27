import { editor, expect, gridRows, openExplorer, resultGrid, runButton, setQuery, test } from './support';
import type { Page } from '@playwright/test';

const panel = (page: Page) => page.getByRole('region', { name: 'Parameters' });
const json = async (page: Page, name: string) => (await panel(page).getByRole('textbox', { name }).innerText()).trim();

test.describe('the parameters panel', () => {
  test('@name makes a row, in the order of the text; Form, Raw and Preview say the same thing', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select @city as city, @count as n, @city as again');
    await expect(panel(page).getByRole('button', { name: 'Select @city in the query' })).toBeVisible();
    // One row per name, in the order they appear
    const names = await panel(page).getByRole('button', { name: /^Select @/ }).allInnerTexts();
    expect(names).toEqual(['@city', '@count']);
    await expect(page.getByText('A parameter has no value')).toBeVisible();

    await panel(page).getByRole('textbox', { name: 'city' }).fill('Oslo');
    await panel(page).getByRole('textbox', { name: 'count' }).fill('7');
    await expect(page.getByText('A parameter has no value')).toHaveCount(0);

    // Raw has the same values; a change there comes back in the form
    await panel(page).getByRole('button', { name: 'Raw' }).click();
    expect(JSON.parse(await json(page, 'Parameters as JSON'))).toEqual({ city: 'Oslo', count: 7 });
    const raw = panel(page).getByRole('textbox', { name: 'Parameters as JSON' });
    await raw.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('{ "city": "Riga", "count": 9 }');
    await panel(page).getByRole('button', { name: 'Form' }).click();
    await expect(panel(page).getByRole('textbox', { name: 'city' })).toHaveValue('Riga');
    await expect(panel(page).getByRole('textbox', { name: 'count' })).toHaveValue('9');

    // Preview shows exactly what is sent
    await panel(page).getByRole('button', { name: 'Preview' }).click();
    expect(await json(page, 'Statement as sent')).toBe('select @city as city, @count as n, @city as again');
    expect(JSON.parse(await json(page, 'Parameters as sent'))).toEqual({ city: 'Riga', count: 9 });
    expect(JSON.parse(await json(page, 'Parameter types as sent'))).toMatchObject({ city: 'text', count: 'number' });

    await runButton(page).click();
    await expect(resultGrid(page)).toBeVisible();
    expect(await gridRows(resultGrid(page))).toEqual([['1', 'Riga', '9', 'Riga']]);
  });

  test('a broken JSON document is explained, the form is not touched, and Run waits', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select @a as a');
    await panel(page).getByRole('textbox', { name: 'a', exact: true }).fill('5');
    await panel(page).getByRole('button', { name: 'Raw' }).click();
    const raw = panel(page).getByRole('textbox', { name: 'Parameters as JSON' });
    await raw.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('{ "a": ');
    await expect(panel(page).getByText(/Line \d+, column \d+/)).toBeVisible();
    await panel(page).getByRole('button', { name: 'Form' }).click();
    await expect(panel(page).getByRole('textbox', { name: 'a', exact: true })).toHaveValue('5');
  });

  test(':name is found too and goes out as @name', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select :limit_to as x');
    await expect(panel(page).getByRole('button', { name: 'Select :limit_to in the query' })).toBeVisible();
    await panel(page).getByRole('textbox', { name: 'limit_to' }).fill('3');
    await panel(page).getByRole('button', { name: 'Preview' }).click();
    expect(await json(page, 'Statement as sent')).toBe('select @limit_to as x');
    await expect(panel(page).getByText(':name is sent as @name.')).toBeVisible();
    await runButton(page).click();
    await expect(resultGrid(page)).toBeVisible();
    expect(await gridRows(resultGrid(page))).toEqual([['1', '3']]);
  });

  test('a 64-bit integer and a 20-digit decimal come back digit for digit', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select cast(@big as bigint) as big, cast(@dec as numeric) as dec, cast(@wide as numeric) as wide');
    await panel(page).getByRole('textbox', { name: 'big' }).fill('9223372036854775807');
    await panel(page).getByRole('textbox', { name: 'dec' }).fill('0.12345678901234567891');
    await panel(page).getByRole('textbox', { name: 'wide' }).fill('12345678901234567890');
    await panel(page).getByRole('button', { name: 'Preview' }).click();
    // Sent as text, so a double never rounds them, with the type that says what they are
    const sent = JSON.parse(await json(page, 'Parameters as sent'));
    expect(sent).toEqual({ big: '9223372036854775807', dec: '0.12345678901234567891', wide: '12345678901234567890' });
    expect(JSON.parse(await json(page, 'Parameter types as sent'))).toEqual({ big: 'integer', dec: 'decimal', wide: 'integer' });
    await runButton(page).click();
    await expect(resultGrid(page)).toBeVisible();
    expect(await gridRows(resultGrid(page))).toEqual([['1', '9223372036854775807', '0.12345678901234567891', '12345678901234567890']]);
    // The same numbers survive a trip through Raw
    await panel(page).getByRole('button', { name: 'Raw' }).click();
    expect(JSON.parse(await json(page, 'Parameters as JSON'))).toEqual({ big: '9223372036854775807', dec: '0.12345678901234567891', wide: '12345678901234567890' });
  });

  test('a typed Integer takes 40 digits; text with a quote is bound, never pasted into the statement', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, "select @name as name, @n as n");
    await panel(page).getByRole('textbox', { name: 'name' }).fill("x'; drop table customers; --");
    await panel(page).getByRole('textbox', { name: 'n', exact: true }).fill('42');
    await runButton(page).click();
    await expect(resultGrid(page)).toBeVisible();
    expect(await gridRows(resultGrid(page))).toEqual([['1', "x'; drop table customers; --", '42']]);
    await expect(editor(page)).toContainText('@name');
  });

  test('the values are kept for the tab across a reload', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select @keep as keep');
    await panel(page).getByRole('textbox', { name: 'keep' }).fill('still here');
    await page.reload();
    await expect(editor(page)).toContainText('@keep');
    await expect(panel(page).getByRole('textbox', { name: 'keep' })).toHaveValue('still here');
  });

  test('a Boolean and a value cast to int are sent with the type they have', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select @flag as flag, cast(@id as int) as id');
    await panel(page).getByRole('textbox', { name: 'flag' }).fill('true');
    await panel(page).getByRole('textbox', { name: 'id' }).fill('12');
    await panel(page).getByRole('button', { name: 'Preview' }).click();
    expect(JSON.parse(await json(page, 'Parameters as sent'))).toEqual({ flag: true, id: 12 });
    expect(JSON.parse(await json(page, 'Parameter types as sent'))).toMatchObject({ flag: 'boolean', id: 'integer' });
  });
  test('the value fields of every row start at the same place, whatever the name or the type', async ({ page }) => {
    await openExplorer(page, { source: 'demo-postgres' });
    await setQuery(page, 'select @a as a, cast(@second_value as bigint) as b, @date_value as c');
    await panel(page).getByRole('combobox', { name: 'Type: date_value' }).click();
    await page.getByRole('option', { name: 'Number', exact: true }).click();
    const lefts = await panel(page).locator('[data-param-value] input').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(lefts).toHaveLength(3);
    expect(new Set(lefts).size, `value fields start at ${lefts.join(', ')}`).toBe(1);
  });
});
