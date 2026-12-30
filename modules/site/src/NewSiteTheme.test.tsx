// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite } from './test/mount';
import { site } from './test/server';
import { detail, theme, themesOverride } from './test/themesFake';

afterEach(unmountSite);

const harbor = theme('harbor', { name: 'Harbor' });
const withPages = detail(harbor, { schemes: [{ id: 'dark', name: 'Night', primary: '#f00', background: '#000' }] });
withPages.manifest = { ...withPages.manifest, pages: ['home', 'about-us', 'pricing'] } as never;

const nextBtn = () => screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement;

async function toThemeStep(themes = [harbor]) {
  const r = await renderSite('/', { override: themesOverride({ themes, details: { harbor: withPages } }) });
  await screen.findByRole('button', { name: 'Open Site s1' });
  fireEvent.click(screen.getAllByRole('button', { name: 'New site' })[0]);
  fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'Shop' } });
  await waitFor(() => expect(nextBtn().disabled).toBe(false));
  fireEvent.click(nextBtn());
  await screen.findByLabelText('Path');
  await waitFor(() => expect(nextBtn().disabled).toBe(false), { timeout: 2000 });
  fireEvent.click(nextBtn());
  return r;
}

describe('new site from a theme', () => {
  it('keeps the four steps when the server has no theme installed', async () => {
    await toThemeStep([]);
    expect(await screen.findByText('Landing page')).toBeTruthy();
    expect(screen.queryByText('Pick a theme')).toBeNull();
  });

  it('offers the themes with the built-in look first, then the theme’s pages (all ticked), and creates with themeId, scheme and the chosen pages', async () => {
    const { site: server, fake } = await toThemeStep();
    expect(await screen.findByText('Pick a theme')).toBeTruthy();
    expect(screen.getByRole('button', { name: /No theme/ })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /Harbor/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Night' }));
    fireEvent.click(nextBtn());
    const boxes = (await screen.findAllByRole('checkbox')) as HTMLInputElement[];
    expect(boxes.map(b => b.checked)).toEqual([true, true, true]);
    expect(screen.getByText('About us')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Pricing'));
    fireEvent.click(nextBtn());
    const summary = screen.getByLabelText('Summary');
    expect(summary.textContent).toContain('harbor');
    expect(summary.textContent).toContain('About us');
    fireEvent.click(screen.getByRole('button', { name: 'Create site' }));
    await waitFor(() => expect(server.calls.filter(c => c.method === 'POST' && c.path.endsWith('/sites'))).toHaveLength(1));
    expect(server.calls.find(c => c.method === 'POST' && c.path.endsWith('/sites'))?.body).toMatchObject({ name: 'Shop', themeId: 'harbor', scheme: 'dark', pages: ['home', 'about-us'] });
    // a theme brings its own pages: no starter pages are made by the Console
    expect(server.calls.filter(c => c.method === 'POST' && c.path.includes('/pages'))).toHaveLength(0);
    await waitFor(() => expect(fake.state.path).toMatch(/^\/s\d+$/), { timeout: 3000 });
  });

  it('with No theme the starters step is the old one', async () => {
    await toThemeStep();
    await screen.findByText('Pick a theme');
    fireEvent.click(nextBtn());
    expect(await screen.findByText('Landing page')).toBeTruthy();
    within(screen.getByRole('dialog')).getByRole('radio', { name: /Business/ });
  });

  it('tells the person what the server noticed while making the site', async () => {
    const themes = themesOverride({ themes: [harbor], details: { harbor: withPages } });
    const { fake } = await renderSite('/', {
      override: (m, r, b, q) => (m === 'POST' && r === '/sites' ? json({ ...site('s9', { name: 'Shop' }), warnings: ['form_created: a Contact form was made for the pages that have a form'] }, 201) : themes(m, r, b, q)),
    });
    await screen.findByRole('button', { name: 'Open Site s1' });
    fireEvent.click(screen.getAllByRole('button', { name: 'New site' })[0]);
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'Shop' } });
    await waitFor(() => expect(nextBtn().disabled).toBe(false));
    fireEvent.click(nextBtn());
    await screen.findByLabelText('Path');
    await waitFor(() => expect(nextBtn().disabled).toBe(false), { timeout: 2000 });
    fireEvent.click(nextBtn());
    fireEvent.click(await screen.findByRole('button', { name: /Harbor/ }));
    fireEvent.click(nextBtn());
    await screen.findAllByRole('checkbox');
    fireEvent.click(nextBtn());
    fireEvent.click(screen.getByRole('button', { name: 'Create site' }));
    await waitFor(() => expect(fake.state.notices.some(n => n.kind === 'info' && n.message.includes('Contact form was made'))).toBe(true));
  });
});
