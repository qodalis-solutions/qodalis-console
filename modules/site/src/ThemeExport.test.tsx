// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite, ALL, WITH_THEMES } from './test/mount';
import { page, site } from './test/server';
import { exported, themesOverride } from './test/themesFake';

afterEach(unmountSite);

async function open(answer: (body: Record<string, unknown>) => Response, permissions = WITH_THEMES) {
  const sent: Array<Record<string, unknown>> = [];
  const themes = themesOverride({ themes: [] });
  const r = await renderSite('/s1?tab=theme', {
    sites: [site('s1', { name: 'My site', homePageId: 'p1' })],
    pages: [page('p1', { siteId: 's1', slug: '', path: '/', title: 'Home' }), page('p2', { siteId: 's1', slug: 'about', path: '/about', title: 'About' })],
    override: (m, route, b, q) => {
      if (m === 'POST' && route === '/sites/s1/theme/export') {
        sent.push(b as Record<string, unknown>);
        return answer(b as Record<string, unknown>);
      }
      return themes(m, route, b, q);
    },
  }, permissions);
  return { ...r, sent };
}
const openDialog = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Download as a theme' }));
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByLabelText(/^About/);
  return dialog;
};
const submit = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Make the theme' }) as HTMLButtonElement;

describe('Download this site as a theme', () => {
  it('is offered only with site:design and site:themes', async () => {
    await open(() => json(exported()), ALL);
    await screen.findByRole('region', { name: 'Theme' });
    expect(screen.queryByRole('button', { name: 'Download as a theme' })).toBeNull();
  });

  it('starts from the site: id and name from its name, version 1.0.0, every page ticked; Make the theme waits for an author', async () => {
    await open(() => json(exported()));
    const dialog = await openDialog();
    expect((within(dialog).getByLabelText(/^Theme id/) as HTMLInputElement).value).toBe('my-site');
    expect((within(dialog).getByLabelText(/^Name/) as HTMLInputElement).value).toBe('My site');
    expect((within(dialog).getByLabelText(/^Version/) as HTMLInputElement).value).toBe('1.0.0');
    expect((within(dialog).getByLabelText(/^About/) as HTMLInputElement).checked).toBe(true);
    expect(submit(dialog).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Author/), { target: { value: 'Ana' } });
    await waitFor(() => expect(submit(dialog).disabled).toBe(false));
    fireEvent.change(within(dialog).getByLabelText(/^Theme id/), { target: { value: 'Bad Id' } });
    fireEvent.blur(within(dialog).getByLabelText(/^Theme id/));
    await waitFor(() => expect(submit(dialog).disabled).toBe(true));
    expect(within(dialog).getByText(/2 to 40 lowercase letters/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Theme id/), { target: { value: 'my-site' } });
    fireEvent.change(within(dialog).getByLabelText(/^Version/), { target: { value: 'one' } });
    await waitFor(() => expect(submit(dialog).disabled).toBe(true));
  });

  it('sends the form, shows the notices the server returns and downloads the zip', async () => {
    const { sent, site: server } = await open(() => json(exported({ warnings: ['font_included: This theme includes the font Fraunces. Make sure its licence allows redistribution before you share the package.'] }), 201));
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/^Author/), { target: { value: 'Ana' } });
    fireEvent.click(within(dialog).getByLabelText(/^Home/));
    await waitFor(() => expect(submit(dialog).disabled).toBe(false));
    fireEvent.click(submit(dialog));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ id: 'my-site', name: 'My site', version: '1.0.0', author: 'Ana', pages: ['p2'], sections: [] });
    const result = await screen.findByRole('dialog');
    expect(await within(result).findByTestId('theme-notices')).toBeTruthy();
    expect(result.textContent).toContain('includes the font Fraunces');
    (URL as unknown as { createObjectURL: unknown }).createObjectURL ??= () => 'blob:x';
    fireEvent.click(within(result).getByRole('button', { name: 'Download the file' }));
    await waitFor(() => expect(server.calls.filter(c => c.method === 'GET' && c.path.endsWith('/themes/my-site/download'))).toHaveLength(1));
  });

  it('offers to replace when the id is taken, then sends replace', async () => {
    let n = 0;
    const { sent } = await open(() => (++n === 1 ? json({ error: 'exists', code: 'theme_exists' }, 409) : json(exported(), 200)));
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/^Author/), { target: { value: 'Ana' } });
    await waitFor(() => expect(submit(dialog).disabled).toBe(false));
    fireEvent.click(submit(dialog));
    expect(await within(dialog).findByText('A theme with this id is already installed.')).toBeTruthy();
    fireEvent.click(within(dialog).getByLabelText('Replace the installed theme with this id'));
    fireEvent.change(within(dialog).getByLabelText(/^Theme id/), { target: { value: 'my-site' } });
    await waitFor(() => expect(submit(dialog).disabled).toBe(false));
    fireEvent.click(submit(dialog));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ replace: true });
  });

  it('shows an export the server refused', async () => {
    await open(() => json({ error: 'bad', code: 'export_invalid' }, 409));
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/^Author/), { target: { value: 'Ana' } });
    await waitFor(() => expect(submit(dialog).disabled).toBe(false));
    fireEvent.click(submit(dialog));
    expect(await within(dialog).findByText('The package made from this site is not valid.')).toBeTruthy();
  });
});
