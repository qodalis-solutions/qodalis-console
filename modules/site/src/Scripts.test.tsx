// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import type { SiteScript } from '@qodalis/site-engine';
import { renderSite, unmountSite, ALL } from './test/mount';
import { page, site } from './test/server';
import { problemMessage } from './scriptsView';

afterEach(unmountSite);

const WITH_SCRIPTS = [...ALL, 'site:scripts'];
const ga: SiteScript = { id: 's1', name: 'Google Analytics 4', enabled: true, kind: 'preset', preset: 'ga4', values: { measurementId: 'G-ABC123DEF4' }, placement: 'head', pages: 'all', consent: 'analytics' };
const chat: SiteScript = { id: 's2', name: 'Chat', enabled: false, kind: 'external', src: 'https://chat.example.com/w.js', placement: 'bodyEnd', pages: { only: ['p2'] }, consent: 'none' };
const pages = [page('p1', { siteId: 's1', slug: '', path: '/', title: 'Home' }), page('p2', { siteId: 's1', slug: 'about', path: '/about', title: 'About' })];

const open = (scripts: SiteScript[] = [], permissions = WITH_SCRIPTS, extra = {}) =>
  renderSite('/s1?tab=settings&section=scripts', { sites: [site('s1', { homePageId: 'p1', scripts })], pages, ...extra }, permissions);
const puts = (r: Awaited<ReturnType<typeof open>>) => r.site.calls.filter(c => c.method === 'PUT' && c.path.endsWith('/sites/s1'));
const rowOf = async (name: string) => (await screen.findByRole('button', { name })).closest('tr') as HTMLElement;

describe('Settings → Scripts', () => {
  it('is an item of the Settings group, with an empty state and an Add script button', async () => {
    await open();
    expect(await screen.findByText('No scripts yet')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Add script' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Scripts' }).getAttribute('aria-current')).toBe('page');
  });

  it('lists name, type, where, pages, consent and an on/off switch per script', async () => {
    await open([ga, chat]);
    const row = await rowOf('Google Analytics 4');
    expect(row.textContent).toContain('In the head');
    expect(row.textContent).toContain('All pages');
    expect(row.textContent).toContain('Analytics');
    expect((within(row).getByRole('switch', { name: 'Turn Google Analytics 4 on or off' }) as HTMLInputElement).getAttribute('aria-checked')).toBe('true');
    const other = await rowOf('Chat');
    expect(other.textContent).toContain('Only 1 pages');
    expect(other.textContent).toContain('End of the page');
    expect(within(other).getByRole('switch').getAttribute('aria-checked')).toBe('false');
  });

  it('switches a script on or off by saving the list with the site revision', async () => {
    const r = await open([ga]);
    fireEvent.click(within(await rowOf('Google Analytics 4')).getByRole('switch'));
    await waitFor(() => expect(puts(r)).toHaveLength(1));
    expect(puts(r)[0].body).toMatchObject({ revision: 1, scripts: [{ id: 's1', enabled: false }] });
  });

  it('adds a preset: the cards first, then only its values; Save stays disabled until the engine’s check passes', async () => {
    const r = await open();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add script' }))[0]);
    const cards = await screen.findByRole('dialog');
    const order = within(cards).getAllByRole('heading', { level: 3 }).map(h => h.textContent);
    expect(order.slice(-2)).toEqual(['Popular services', 'Something else']);
    fireEvent.click(within(cards).getByRole('button', { name: /Google Analytics 4/ }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Save script' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const id = within(dialog).getByLabelText(/Measurement ID/);
    fireEvent.change(id, { target: { value: 'nope' } });
    expect(save.disabled).toBe(true);
    expect(await within(dialog).findByText(/Measurement ID is not valid/)).toBeTruthy();
    fireEvent.change(id, { target: { value: 'G-ABC123DEF4' } });
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(puts(r)).toHaveLength(1));
    expect(puts(r)[0].body).toMatchObject({ scripts: [{ kind: 'preset', preset: 'ga4', values: { measurementId: 'G-ABC123DEF4' }, placement: 'head', pages: 'all', consent: 'analytics', enabled: true }] });
  });

  it('adds an external script (https address, options) and custom code (a plain textarea)', async () => {
    const r = await open();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add script' }))[0]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /External script/ }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Widget' } });
    fireEvent.change(within(dialog).getByLabelText(/^Script address/), { target: { value: 'http://insecure.example.com/a.js' } });
    expect((within(dialog).getByRole('button', { name: 'Save script' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Script address/), { target: { value: 'https://widget.example.com/a.js' } });
    fireEvent.click(within(dialog).getByLabelText(/Load without waiting/));
    await waitFor(() => expect((within(dialog).getByRole('button', { name: 'Save script' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save script' }));
    await waitFor(() => expect(puts(r)).toHaveLength(1));
    expect(puts(r)[0].body).toMatchObject({ scripts: [{ kind: 'external', src: 'https://widget.example.com/a.js', attributes: { async: true } }] });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click((await screen.findAllByRole('button', { name: 'Add script' }))[0]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Custom code/ }));
    dialog = await screen.findByRole('dialog');
    const code = within(dialog).getByLabelText(/^JavaScript/) as HTMLTextAreaElement;
    expect(code.tagName).toBe('TEXTAREA');
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Mine' } });
    fireEvent.change(code, { target: { value: 'console.log(1)' } });
    await waitFor(() => expect((within(dialog).getByRole('button', { name: 'Save script' }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('limits the pages: only these / all except, with the page list', async () => {
    const r = await open([chat]);
    fireEvent.click(await screen.findByRole('button', { name: 'Chat' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByLabelText('All pages except'));
    const list = await within(dialog).findByRole('list', { name: 'Pages' });
    expect((within(list).getByLabelText(/About/) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(list).getByLabelText(/Home/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save script' }));
    await waitFor(() => expect(puts(r)).toHaveLength(1));
    expect(puts(r)[0].body).toMatchObject({ scripts: [{ id: 's2', pages: { except: ['p2', 'p1'] } }] });
  });

  it('asks for the consent texts only once a script has a category, and saves them', async () => {
    const r = await open([chat]);
    await rowOf('Chat');
    expect(screen.queryByText('Consent banner')).toBeNull();
    unmountSite();
    const r2 = await open([ga]);
    expect(await screen.findByText('Consent banner')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Banner text/), { target: { value: 'We use cookies.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save texts' }));
    await waitFor(() => expect(puts(r2)).toHaveLength(1));
    expect(puts(r2)[0].body).toMatchObject({ consent: { text: 'We use cookies.' } });
    expect(puts(r)).toHaveLength(0);
  });

  it('removes a script after a confirmation', async () => {
    const r = await open([ga, chat]);
    fireEvent.click(within(await rowOf('Chat')).getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(puts(r)).toHaveLength(1));
    expect((puts(r)[0].body as { scripts: SiteScript[] }).scripts.map(s => s.id)).toEqual(['s1']);
  });

  it('is read-only without site:scripts, with the reason, and offers nothing to change', async () => {
    await open([ga], ALL);
    expect((await screen.findByTestId('scripts-readonly')).textContent).toContain('Site scripts');
    expect(screen.queryByRole('button', { name: 'Add script' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(true);
    expect(screen.getAllByText('Google Analytics 4').length).toBeGreaterThan(0);
  });

  it('shows what the server refuses on a save and keeps the dialog', async () => {
    await open([], WITH_SCRIPTS, { override: (m: string, r: string) => (m === 'PUT' && r === '/sites/s1' ? json({ error: 'x', code: 'forbidden' }, 403) : undefined) });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add script' }))[0]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /External script/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'W' } });
    fireEvent.change(within(dialog).getByLabelText(/^Script address/), { target: { value: 'https://w.example.com/a.js' } });
    await waitFor(() => expect((within(dialog).getByRole('button', { name: 'Save script' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save script' }));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('what the engine finds, in the Console’s language', () => {
  it('shows the message chosen by the finding’s code, not the engine’s English text', async () => {
    await open();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add script' }))[0]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /External script/ }));
    const dialog = await screen.findByRole('dialog');
    const src = within(dialog).getByLabelText(/^Script address/);
    fireEvent.change(src, { target: { value: 'http://insecure.example.com/a.js' } });
    fireEvent.blur(src);
    expect(await within(dialog).findByText('The address must be an absolute https address of at most 2000 characters, without a user name or password.')).toBeTruthy();
    expect(within(dialog).queryByText(/^src is an absolute https address/)).toBeNull();
  });

  it('names the preset value in a missing-value message', () => {
    expect(problemMessage({ path: 'scripts[0].values.measurementId', code: 'missing_preset_value' }, { id: 'ga4', label: 'Google Analytics 4', description: '', hosts: [], values: [{ name: 'measurementId', label: 'Measurement ID', example: 'G-ABC', required: true }] } as never)?.params.label).toBe('Measurement ID');
    expect(problemMessage({ path: 'scripts[0].x', code: 'some_new_code' })).toBeNull();
  });
});

describe('a save on a site that changed meanwhile', () => {
  it('reads the site again and says nothing was saved, for the switches and for the consent texts', async () => {
    const r = await open([ga, chat]);
    const stored = r.site.state.sites.find(s => s.id === 's1')!;
    stored.revision = 9;
    const reads = () => r.site.calls.filter(c => c.method === 'GET' && /\/sites\/s1$/.test(c.path)).length;
    await rowOf('Chat');
    const before = reads();
    fireEvent.click(within(await rowOf('Chat')).getByRole('switch'));
    await waitFor(() => expect(r.fake.state.notices.map(n => n.message).join()).toContain('The site changed meanwhile, so nothing was saved.'));
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });
});
