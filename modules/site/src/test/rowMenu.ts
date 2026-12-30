import { fireEvent, screen, within } from '@testing-library/react';

/** Opens the "…" menu of a row (the row, or its actions group) and returns the menu. */
export async function openRowMenu(row: HTMLElement): Promise<HTMLElement> {
  const group = row.getAttribute('role') === 'group' ? row : within(row).getByRole('group');
  fireEvent.click(within(group).getByRole('button', { name: 'More actions' }));
  return screen.findByRole('menu');
}

/** Opens the row's "…" menu and returns the item `action`. */
export async function rowMenuItem(row: HTMLElement, action: string): Promise<HTMLButtonElement> {
  return within(await openRowMenu(row)).getByRole('menuitem', { name: action }) as HTMLButtonElement;
}

/** Opens the row's "…" menu and chooses `action`. */
export async function pickRowAction(row: HTMLElement, action: string): Promise<void> {
  fireEvent.click(await rowMenuItem(row, action));
}

/** The table row that holds `text`. */
export const rowOf = (text: string | RegExp): HTMLElement => screen.getByText(text).closest('tr') as HTMLElement;
