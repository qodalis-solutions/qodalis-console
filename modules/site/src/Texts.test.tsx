// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { pickRowAction, rowOf } from './test/rowMenu';
import { renderSite, unmountSite, ALL } from './test/mount';
import { page, site } from './test/server';
import { textsOverride, type TextsFake } from './test/textsFake';
import { boundText, nameProblem, textNameFrom, valueProblem } from './textsView';

afterEach(unmountSite);

const open = (fake: TextsFake, path = '/s1?tab=texts', permissions = ALL, extra: Parameters<typeof renderSite>[1] = {}) => {
  fake.calls ??= [];
  return renderSite(path, { override: textsOverride(fake), ...extra }, permissions);
};

describe('the text rules', () => {
  it('checks the name as the engine does', () => {
    expect(nameProblem('', [])).toBe('required');
    expect(nameProblem('Hours', [])).toBe('format');
    expect(nameProblem('1hours', [])).toBe('format');
    expect(nameProblem('a'.repeat(41), [])).toBe('format');
    expect(nameProblem('hours', ['hours'])).toBe('duplicate');
    expect(nameProblem('opening_hours', ['hours'])).toBeNull();
  });
  it('checks the value', () => {
    expect(valueProblem('line one\nline two\tok')).toBeNull();
    expect(valueProblem('a'.repeat(2001))).toBe('long');
    expect(valueProblem('bad\u0007')).toBe('control');
  });
  it('makes a name from words and reads a binding', () => {
    expect(textNameFrom('Opening hours!')).toBe('opening_hours');
    expect(textNameFrom('9 to 5')).toBe('t_9_to_5');
    expect(boundText({ bind: { text: 'phone' } })).toBe('phone');
    expect(boundText({ bind: { text: 'Phone' } })).toBeNull();
    expect(boundText('phone')).toBeNull();
    expect(boundText({ bind: { text: 'a' }, extra: 1 })).toBeNull();
  });
});

describe('Content → Texts', () => {
  it('is an item of Content and lists the texts', async () => {
    await open({ texts: { phone: '+1 555 0100', hours: 'Mon to Fri, 9 to 5' } });
    expect(await screen.findByText('hours')).toBeTruthy();
    expect(screen.getByText('phone')).toBeTruthy();
    expect(screen.getAllByText('Mon to Fri, 9 to 5').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Texts').length).toBeGreaterThan(0);
  });

  it('says so when there is none', async () => {
    await open({ texts: {} });
    expect(await screen.findByText('No texts yet')).toBeTruthy();
  });

  it('adds a text: Save stays disabled until the name is valid', async () => {
    const fake: TextsFake = { texts: {} };
    await open(fake);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add text' }))[0]);
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Save text' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Not Valid' } });
    expect(await within(dialog).findByText(/Use a to z/)).toBeTruthy();
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'opening_hours' } });
    fireEvent.change(within(dialog).getByLabelText('Text'), { target: { value: 'Mon to Fri' } });
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(fake.texts).toEqual({ opening_hours: 'Mon to Fri' }));
    expect(fake.calls![0]).toMatchObject({ method: 'PUT', body: { value: 'Mon to Fri' } });
    expect(await screen.findByText('opening_hours')).toBeTruthy();
  });

  it('edits the value, the name stays fixed', async () => {
    const fake: TextsFake = { texts: { phone: '+1' }, rebuilt: true };
    await open(fake);
    fireEvent.click(await screen.findByRole('button', { name: 'phone' }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText(/^Name/) as HTMLInputElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Text'), { target: { value: '+1 555' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save text' }));
    await waitFor(() => expect(fake.texts.phone).toBe('+1 555'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('removes after a confirmation', async () => {
    const fake: TextsFake = { texts: { phone: '+1', hours: '9 to 5' } };
    await open(fake);
    await screen.findByText('phone');
    await pickRowAction(rowOf('phone'), 'Remove');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(Object.keys(fake.texts)).toEqual(['hours']));
  });

  it('is read-only without site:edit', async () => {
    await open({ texts: { phone: '+1' } }, '/s1?tab=texts', ['site:read']);
    expect(await screen.findByText('phone')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add text' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'phone' })).toBeNull();
  });
});

describe('a text that is still shown', () => {
  it('lists where in the table and, to remove it anyway, asks and keeps the words (?force=1)', async () => {
    const fake: TextsFake = { texts: { phone: '+1 555' }, usedBy: { phone: [{ pageId: 'p1', pageTitle: 'Contact' }, { partId: 'h1', partName: 'Footer' }] } };
    await open(fake);
    expect(await screen.findByText('Contact, Footer')).toBeTruthy();
    await pickRowAction(rowOf('phone'), 'Remove');
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Contact, Footer');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove anyway' }));
    await waitFor(() => expect(fake.texts).toEqual({}));
    expect(fake.calls!.find(c => c.method === 'DELETE')?.route).toMatch(/phone$/);
    expect(fake.query).toBe('force=1');
  });

  it('a text nobody shows is removed with the plain confirmation', async () => {
    const fake: TextsFake = { texts: { phone: '+1' } };
    await open(fake);
    await screen.findByText('Not used yet');
    await pickRowAction(rowOf('phone'), 'Remove');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(fake.texts).toEqual({}));
    expect(fake.query).toBeUndefined();
  });
});

describe('"Use a site text" in the block inspector', () => {
  const hero = page('p1', { slug: '', path: '/', title: 'Home', document: { version: 1, blocks: [{ id: 'hero1', type: 'hero', settings: { title: 'Hello' } }] } });
  const openEditor = async (fake: TextsFake) => {
    fake.calls ??= [];
    const r = await renderSite('/s1/pages/p1', { sites: [site('s1', { homePageId: 'p1' })], pages: [hero], override: textsOverride(fake) }, ALL);
    fireEvent.click(await screen.findByRole('treeitem', { name: /Hero/ }));
    return r;
  };

  it('is one small icon button on the label row of a text field, not a row of its own', async () => {
    await openEditor({ texts: { tagline: 'x' } });
    const button = (await screen.findAllByRole('button', { name: 'Use a site text' }))[0];
    expect(button.getAttribute('title')).toBe('Use a site text');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryAllByRole('switch', { name: 'Use a site text' })).toHaveLength(0);
    expect(button.parentElement!.parentElement!.querySelector('label')).toBeTruthy();
  });

  it('binds the field to a text, shows its value read-only, and a click on Save writes the binding', async () => {
    const fake: TextsFake = { texts: { tagline: 'Fresh bread daily' } };
    await openEditor(fake);
    const toggle = (await screen.findAllByRole('button', { name: 'Use a site text' }))[0];
    fireEvent.click(toggle);
    fireEvent.click(await screen.findByRole('combobox', { name: 'Site text' }));
    fireEvent.click(await screen.findByRole('option', { name: 'tagline' }));
    expect((await screen.findByTestId('bound-value')).textContent).toBe('Fresh bread daily');
    // a compact chip row: the name, a preview, Edit and Unbind
    const chip = screen.getByTestId('bound-text');
    expect(within(chip).getByText('tagline')).toBeTruthy();
    expect(within(chip).getByRole('button', { name: 'Edit text' })).toBeTruthy();
    fireEvent.click(within(chip).getByRole('button', { name: 'Unbind' }));
    await waitFor(() => expect(screen.queryByTestId('bound-text')).toBeNull());
    fireEvent.click((await screen.findAllByRole('button', { name: 'Use a site text' }))[0]);
    fireEvent.click(await screen.findByRole('combobox', { name: 'Site text' }));
    fireEvent.click(await screen.findByRole('option', { name: 'tagline' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('creates a new text from the field and binds it', async () => {
    const fake: TextsFake = { texts: {} };
    await openEditor(fake);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Use a site text' }))[0]);
    // there is no text yet: the dialog to create one opens at once
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'welcome' } });
    fireEvent.change(within(dialog).getByLabelText('Text'), { target: { value: 'Welcome in' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save text' }));
    await waitFor(() => expect(fake.texts).toEqual({ welcome: 'Welcome in' }));
    expect((await screen.findByTestId('bound-value')).textContent).toBe('Welcome in');
  });
});

describe('what a saved text says about the live site', () => {
  const save = async (fake: TextsFake, permissions = ALL, extra: Parameters<typeof renderSite>[1] = {}) => {
    const ctx = await open(fake, '/s1?tab=texts', permissions, extra);
    fireEvent.click(await screen.findByRole('button', { name: 'phone' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Text'), { target: { value: '+1 555' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save text' }));
    await waitFor(() => expect(fake.texts.phone).toBe('+1 555'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    return ctx;
  };
  const notices = (ctx: Awaited<ReturnType<typeof open>>) => ctx.fake.state.notices.map((n: { message: string }) => n.message);

  it('scheduled and rate_limited say so in a notice', async () => {
    const a = await save({ texts: { phone: '+1' }, saved: { live: false, reason: 'scheduled' } });
    expect(notices(a)).toContain('Saved "phone". The live site updates in a few seconds.');
    expect(screen.queryByTestId('texts-publish-needed')).toBeNull();
    unmountSite();
    const b = await save({ texts: { phone: '+1' }, saved: { live: false, reason: 'rate_limited' } });
    expect(notices(b).join()).toContain('Too many changes in a short time');
  });

  it.each(['publish_needed', 'render_on_client'])('%s: says visitors see it after the next publish, with Publish now that opens the publish dialog', async reason => {
    const ctx = await save({ texts: { phone: '+1' }, saved: { live: false, reason } });
    const line = await screen.findByTestId('texts-publish-needed');
    expect(line.textContent).toContain('Saved "phone". Visitors see it after the next publish.');
    expect(notices(ctx)).toEqual([]);
    fireEvent.click(within(line).getByRole('button', { name: 'Publish now' }));
    expect(await screen.findByRole('dialog', { name: 'Publish site' })).toBeTruthy();
  });

  it('Publish now opens the publish dialog with the rebuild ticked and Publish enabled, says why, and the line is gone when the publish is done, even while the result is still open', async () => {
    await save({ texts: { phone: '+1' }, saved: { live: false, reason: 'render_on_client' } }, ALL, { publishWarnings: ['A warning'] });
    fireEvent.click(within(await screen.findByTestId('texts-publish-needed')).getByRole('button', { name: 'Publish now' }));
    const dialog = await screen.findByRole('dialog', { name: 'Publish site' });
    expect(within(dialog).getByTestId('publish-rebuild-because').textContent).toBe('The text "phone" changed: the site is built again so the pages that show it are up to date.');
    expect((within(dialog).getByRole('checkbox', { name: /Rebuild/ }) as HTMLInputElement).checked).toBe(true);
    const publish = within(dialog).getByRole('button', { name: /^Publish (site|\d+ pages?)$/ }) as HTMLButtonElement;
    expect(publish.disabled).toBe(false);
    fireEvent.click(publish);
    await screen.findByRole('dialog', { name: /is live/ });
    expect(screen.queryByTestId('texts-publish-needed')).toBeNull();
  });

  it('a site the server says needs a rebuild has the site-wide rebuild ticked, so Publish is enabled with no page changed', async () => {
    await renderSite('/s1?tab=pages', { sites: [site('s1', { rebuildNeeded: true })], pages: [page('p1', { state: 'published', title: 'Home', slug: '', path: '/' })] }, ALL);
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Publish site…' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('publish-state').textContent).toBe('The live pages are out of date: the site needs to be built again');
    expect((within(dialog).getByRole('checkbox', { name: /Site-wide changes/ }) as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByRole('button', { name: /^Publish (site|\d+ pages?)$/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('says what happens to the live pages: they stay as they are, or with the rebuild ticked they are all built again', async () => {
    await renderSite('/s1?tab=pages', { sites: [site('s1', { rebuildNeeded: true })], pages: [page('p1', { state: 'published', title: 'Home', slug: '', path: '/' }), page('p2', { state: 'published', title: 'About', slug: 'about', path: '/about' })] }, ALL);
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Publish site…' }));
    const dialog = await screen.findByRole('dialog');
    expect((await within(dialog).findByTestId('publish-unchanged')).textContent).toBe('All 2 live pages are built again.');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Site-wide changes/ }));
    expect(within(dialog).getByTestId('publish-unchanged').textContent).toBe('2 live pages stay as they are.');
  });

  it('offers no Publish now without site:publish, and a live rebuild says it is live', async () => {
    await save({ texts: { phone: '+1' }, saved: { live: false, reason: 'render_on_client' } }, ['site:read', 'site:edit']);
    expect((await screen.findByTestId('texts-publish-needed')).querySelector('button')).toBeNull();
    unmountSite();
    const live = await save({ texts: { phone: '+1' }, rebuilt: true, saved: { live: true } });
    expect(notices(live).join()).toContain('live');
  });
});

describe('live, but out of date (the server says rebuildNeeded)', () => {
  const live = (extra: Record<string, unknown> = {}) => site('s1', { homePageId: 'p1', activeVersionId: 'v1', ...extra });
  const pages = () => [page('p1', { state: 'published', title: 'Home', slug: '', path: '/' })];

  it('the Overview band, the header badge and the Publish button say so, with Publish now opening the dialog', async () => {
    await renderSite('/s1', { sites: [live({ rebuildNeeded: true })], pages: pages() }, ALL);
    const band = await screen.findByRole('region', { name: 'Status' });
    expect(within(band).getByText('Live, but out of date: changes are waiting to be published')).toBeTruthy();
    expect(screen.getAllByText('Live · changes waiting').length).toBeGreaterThan(0);
    // the band says it on the Overview, so the header does not say it twice
    expect(screen.queryByTestId('header-waiting')).toBeNull();
    expect(within(band).getByTestId('band-icon').dataset.icon).toBe('waiting');
    expect(within(screen.getByRole('banner')).getByRole('button', { name: /Publish/ }).querySelector('[role="img"]')).toBeTruthy();
    fireEvent.click(within(band).getByRole('button', { name: 'Publish now' }));
    expect(await screen.findByRole('dialog', { name: 'Publish site' })).toBeTruthy();
  });

  it('says it in the header on the other sections', async () => {
    await renderSite('/s1?tab=pages', { sites: [live({ rebuildNeeded: true })], pages: pages() }, ALL);
    expect((await screen.findByTestId('header-waiting')).textContent).toBe('Live, but out of date: changes are waiting to be published');
  });

  it('says plain "Live" when nothing waits, and offers no Publish now without site:publish', async () => {
    await renderSite('/s1', { sites: [live()], pages: pages() }, ALL);
    const band = await screen.findByRole('region', { name: 'Status' });
    expect(within(band).queryByRole('button', { name: 'Publish now' })).toBeNull();
    expect(screen.queryByTestId('header-waiting')).toBeNull();
    unmountSite();
    await renderSite('/s1', { sites: [live({ rebuildNeeded: true })], pages: pages() }, ['site:read']);
    expect(within(await screen.findByRole('region', { name: 'Status' })).queryByRole('button', { name: 'Publish now' })).toBeNull();
  });

  it('the site list card shows the same chip', async () => {
    await renderSite('/', { sites: [live({ rebuildNeeded: true })], pages: pages() }, ALL);
    const card = (await screen.findByRole('button', { name: /^Open / })).closest('li') as HTMLElement;
    expect(card.textContent).toContain('Live · changes waiting');
  });

  it('reads the site again after a text is saved, so the state appears without a reload', async () => {
    const fake: TextsFake = { texts: { phone: '+1' }, saved: { live: false, reason: 'publish_needed' } };
    const ctx = await open(fake);
    const reads = () => ctx.site.calls.filter(c => c.method === 'GET' && /\/sites\/s1$/.test(c.path)).length;
    await screen.findByRole('button', { name: 'phone' });
    const before = reads();
    fireEvent.click(screen.getByRole('button', { name: 'phone' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Text'), { target: { value: '+1 555' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save text' }));
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });
});

describe('the address in the site header', () => {
  it('is worked out from this Console’s address for a domain without a public address, with a hint that links to Address; nothing when a public address is set', async () => {
    const ctx = await renderSite('/s1', { sites: [site('s1', { hosts: ['www.example.com'], activeVersionId: 'v1' })], pages: [page('p1', { state: 'published', title: 'Home', slug: '', path: '/' })] }, ALL);
    const header = await screen.findByRole('banner');
    expect(within(header).getByRole('link', { name: /^Open / }).getAttribute('href')).toBe('http://www.example.com:3000/');
    fireEvent.click(within(header).getByRole('button', { name: 'Set the public address.' }));
    await waitFor(() => expect(ctx.fake.state.path).toContain('section=address'));
    unmountSite();
    await renderSite('/s1', { sites: [site('s1', { hosts: ['www.example.com'], baseUrl: 'https://www.example.com', activeVersionId: 'v1' })], pages: [page('p1', { state: 'published', title: 'Home', slug: '', path: '/' })] }, ALL);
    const again = await screen.findByRole('banner');
    expect(within(again).getByRole('link', { name: /^Open / }).getAttribute('href')).toBe('https://www.example.com/');
    expect(within(again).queryByTestId('address-guessed')).toBeNull();
  });
});
