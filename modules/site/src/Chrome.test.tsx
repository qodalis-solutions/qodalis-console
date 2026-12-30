// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, selectedText } from '@qodalis/console-kit/testing';
import { ALL, renderSite, unmountSite } from './test/mount';
import { page, part, site, version, type Options } from './test/server';

// A stand-in for the media picker (the Settings tab shows two)
vi.mock('./pickers/MediaPicker', () => ({
  default: ({ id, label }: { id?: string; label: string }) => <button id={id} type="button" aria-label={label}>{label}</button>,
}));

beforeEach(() => localStorage.clear());
afterEach(unmountSite);

const parts = () => [part('h1', { kind: 'header', name: 'Main header' }), part('h2', { kind: 'header', name: 'Slim header' }), part('f1', { kind: 'footer', name: 'Main footer' }), part('sn', { kind: 'snippet', name: 'Snippet' })];
const calls = (ctx: Awaited<ReturnType<typeof renderSite>>, method: string, suffix: string) => ctx.site.calls.filter(c => c.method === method && c.path.endsWith(suffix));

describe('the page settings: Header and Footer', () => {
  const edit = async (options: Options = {}, permissions = ALL) => {
    const ctx = await renderSite('/s1/pages/p2', { parts: parts(), ...options }, permissions);
    await screen.findByRole('tree', { name: 'Outline' });
    return ctx;
  };

  it('offers Default, None and the site\'s parts of that kind by name, and shows Default for a page that has no choice', async () => {
    await edit();
    await waitFor(() => expect(selectedText('Header')).toEqual(["Default (the site's)"]));
    expect(selectedText('Footer')).toEqual(["Default (the site's)"]);
    await screen.findByRole('heading', { name: 'Page settings' });
    // the header list holds header parts only
    const trigger = screen.getByRole('combobox', { name: 'Header' });
    fireEvent.click(trigger);
    const list = document.getElementById(trigger.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(within(list).getAllByRole('option').map(o => o.textContent)).toEqual(["Default (the site's)", 'None', 'Main header', 'Slim header']);
  });

  it('saves the choice with the page (PUT carries header and footer) and keeps it after the save', async () => {
    const ctx = await edit();
    await chooseOption('Header', 'Slim header');
    await chooseOption('Footer', 'None');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(ctx, 'PUT', '/pages/p2')).toHaveLength(1));
    expect(calls(ctx, 'PUT', '/pages/p2')[0].body).toMatchObject({ header: 'h2', footer: 'none', revision: 1 });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true));
    expect(selectedText('Header')).toEqual(['Slim header']);
    expect(selectedText('Footer')).toEqual(['None']);
    expect(ctx.site.state.pages.find(p => p.id === 'p2')).toMatchObject({ header: 'h2', footer: 'none' });
  });

  it('shows a saved part by its name', async () => {
    await edit({ pages: [page('p2', { slug: 'about', path: '/about', title: 'About', header: 'h1', footer: 'f1' })] });
    await waitFor(() => expect(selectedText('Header')).toEqual(['Main header']));
    expect(selectedText('Footer')).toEqual(['Main footer']);
  });

  it('shows a part that is gone as "Missing part" with an explanation, and a new choice clears it', async () => {
    const ctx = await edit({ pages: [page('p2', { slug: 'about', path: '/about', title: 'About', header: 'gone' })] });
    await waitFor(() => expect(selectedText('Header')).toEqual(['Missing part']));
    expect(screen.getByText('The part this page used is gone. Choose another option.')).toBeTruthy();
    await chooseOption('Header', "Default (the site's)");
    expect(screen.queryByText('The part this page used is gone. Choose another option.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(ctx, 'PUT', '/pages/p2')).toHaveLength(1));
    expect(calls(ctx, 'PUT', '/pages/p2')[0].body).toMatchObject({ header: 'default' });
  });

  it('shows the refusal of an unknown part from the server under the field', async () => {
    const ctx = await edit({ pages: [page('p2', { slug: 'about', path: '/about', title: 'About', header: 'gone' })] });
    await waitFor(() => expect(selectedText('Header')).toEqual(['Missing part']));
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'About us' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(ctx, 'PUT', '/pages/p2')).toHaveLength(1));
    expect(ctx.site.state.pages.find(p => p.id === 'p2')?.header).toBe('gone');
    expect(await screen.findAllByText(/unknown_part|not exist|header/i)).toBeTruthy();
  });

  it('is read-only for a viewer', async () => {
    await edit({}, ['site:read']);
    const trigger = await screen.findByRole('combobox', { name: 'Header' });
    expect((trigger as HTMLButtonElement).disabled).toBe(true);
  });

  it('passes the choice to the preview bundle: the draft bundle carries the parts and the page choice', async () => {
    const ctx = await edit({ pages: [page('p2', { slug: 'about', path: '/about', title: 'About', header: 'h1' })] });
    await waitFor(() => expect(ctx.site.calls.some(c => c.method === 'POST' && c.path.endsWith('/bundle'))).toBe(true));
    const { bundle } = ctx.site.state.parts.length ? { bundle: ctx.site.bundleOf('s1', true) } : { bundle: null };
    expect(bundle?.parts?.map(p => p.id)).toEqual(['f1', 'h1', 'h2']);
    expect(bundle?.pages.find(p => p.id === 'p2')?.header).toBe('h1');
  });
});

describe('the site settings: default Header and Footer', () => {
  const open = (permissions?: string[], options: Options = {}) => renderSite('/s1?tab=settings', { parts: parts(), ...options }, permissions);

  it('offers Built-in and the parts of that kind, and sends the choice with the revision', async () => {
    const ctx = await open(undefined, { sites: [site('s1', { homePageId: 'p1', revision: 5 })] });
    await screen.findByDisplayValue('Title s1');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Default header' }).textContent).toContain('Built-in'));
    const trigger = screen.getByRole('combobox', { name: 'Default header' });
    fireEvent.click(trigger);
    const list = document.getElementById(trigger.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(within(list).getAllByRole('option').map(o => o.textContent)).toEqual(['Built-in', 'Main header', 'Slim header']);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    await chooseOption('Default header', 'Slim header');
    await chooseOption('Default footer', 'Main footer');
    const save = within(screen.getByRole('region', { name: 'Site' })).getByRole('button', { name: 'Save' });
    fireEvent.click(save);
    await waitFor(() => expect(calls(ctx, 'PUT', '/sites/s1')).toHaveLength(1));
    expect(calls(ctx, 'PUT', '/sites/s1')[0].body).toEqual({ header: 'h2', footer: 'f1', revision: 5 });
    await waitFor(() => expect(ctx.site.state.sites[0]).toMatchObject({ header: 'h2', footer: 'f1' }));
  });

  it('goes back to the built-in one with null, and sends no revision for other changes', async () => {
    const ctx = await open(undefined, { sites: [site('s1', { homePageId: 'p1', header: 'h1' })] });
    await screen.findByDisplayValue('Title s1');
    await waitFor(() => expect(selectedText('Default header')).toEqual(['Main header']));
    await chooseOption('Default header', 'Built-in');
    fireEvent.click(within(screen.getByRole('region', { name: 'Site' })).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(ctx, 'PUT', '/sites/s1')).toHaveLength(1));
    expect(calls(ctx, 'PUT', '/sites/s1')[0].body).toEqual({ header: null, revision: 1 });
  });

  it('shows a part that is gone as "Missing part"', async () => {
    await open(undefined, { sites: [site('s1', { homePageId: 'p1', footer: 'gone' })] });
    await waitFor(() => expect(selectedText('Default footer')).toEqual(['Missing part']));
  });

  it('is disabled with the reason without site:design, and links to the Design tab', async () => {
    await open(['site:read', 'site:edit']);
    await screen.findByDisplayValue('Title s1');
    expect((screen.getByRole('combobox', { name: 'Default header' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('combobox', { name: 'Default footer' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText('Changing the header and footer needs the design permission.')).toHaveLength(2);
  });

  it('has an "Edit in Design" link to the Design tab', async () => {
    const ctx = await open();
    await screen.findByDisplayValue('Title s1');
    fireEvent.click(screen.getByRole('button', { name: 'Edit in Design' }));
    expect(ctx.fake.state.path).toBe('/s1?tab=design&view=header');
    expect(await screen.findByRole('tab', { name: 'Header' })).toBeTruthy();
  });
});

describe('build warnings', () => {
  const EVIL = '<img src=x onerror="window.__pwned = true"> Page /a: the video was skipped';
  const many = (n: number) => Array.from({ length: n }, (_, i) => `Warning number ${i + 1}`);

  const publish = async (options: Options) => {
    const ctx = await renderSite('/s1', options);
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Publish site…' }));
    const d = await screen.findByRole('dialog');
    fireEvent.click(within(d).getByRole('button', { name: 'Publish site' }));
    return ctx;
  };

  it('shows the warnings of a publish as plain text before closing: a markup warning stays text', async () => {
    const ctx = await publish({ publishWarnings: [EVIL, 'Second'] });
    const d = await screen.findByRole('dialog', { name: /is live/ });
    expect(within(d).getByText('The site was built with 2 warnings')).toBeTruthy();
    const list = within(d).getByRole('list', { name: 'Build warnings' });
    expect(within(list).getAllByRole('listitem').map(li => li.textContent)).toEqual([EVIL, 'Second']);
    expect(d.querySelector('img')).toBeNull();
    expect((window as unknown as { __pwned?: boolean }).__pwned).toBeUndefined();
    // the page list reloads when the result is closed
    const before = ctx.site.calls.filter(c => c.method === 'GET' && c.path.includes('/pages')).length;
    fireEvent.click(within(d).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(ctx.site.calls.filter(c => c.method === 'GET' && c.path.includes('/pages')).length).toBeGreaterThan(before));
  });

  it('says "1 warning" and folds a long list (more than five) behind "Show all"', async () => {
    await publish({ publishWarnings: ['Only one'] });
    expect(await screen.findByText('The site was built with 1 warning')).toBeTruthy();
    expect(screen.getByText('Only one')).toBeTruthy();
    expect(screen.queryByText('Show all 1 warnings')).toBeNull();
    unmountSite();
    await publish({ publishWarnings: many(8) });
    expect(await screen.findByText('The site was built with 8 warnings')).toBeTruthy();
    const summary = screen.getByText('Show all 8 warnings');
    expect((summary.closest('details') as HTMLDetailsElement).open).toBe(false);
    expect(within(screen.getByRole('dialog')).getAllByRole('listitem', { hidden: true })).toHaveLength(8);
    fireEvent.click(summary);
    expect((summary.closest('details') as HTMLDetailsElement).open).toBe(true);
  });

  it('closes at once when there are no warnings', async () => {
    await publish({});
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(/The site was built with/)).toBeNull();
  });

  it('a client build sends the engine\'s warnings in the upload body and shows what the server kept', async () => {
    const ctx = await publish({ info: { render: 'client' } });
    await waitFor(() => expect(calls(ctx, 'POST', '/sites/s1/versions')).toHaveLength(1), { timeout: 5000 });
    const body = calls(ctx, 'POST', '/sites/s1/versions')[0].body as { warnings: unknown };
    expect(Array.isArray(body.warnings)).toBe(true);
    expect((body.warnings as unknown[]).every(w => typeof w === 'string')).toBe(true);
    expect(ctx.site.state.versions[0].warnings).toEqual(body.warnings);
  });

  it('puts a count badge on a version with warnings, with the list in a dialog as text; versions without have none', async () => {
    await renderSite('/s1?tab=versions', { versions: [version('v2', 2, { active: true, warnings: [EVIL, 'Other'] }), version('v1', 1)] });
    const row2 = (await screen.findByText('Version 2')).closest('tr') as HTMLElement;
    expect(within(row2).getByText('2 warnings')).toBeTruthy();
    expect(within((screen.getByText('Version 1')).closest('tr') as HTMLElement).queryByText(/warning/)).toBeNull();
    fireEvent.click(within(row2).getByRole('button', { name: /Show warnings/ }));
    const d = await screen.findByRole('dialog', { name: 'Warnings of version 2' });
    expect(within(within(d).getByRole('list', { name: 'Build warnings' })).getAllByRole('listitem').map(li => li.textContent)).toEqual([EVIL, 'Other']);
    expect(d.querySelector('img')).toBeNull();
    expect((window as unknown as { __pwned?: boolean }).__pwned).toBeUndefined();
  });

  it('shows one warning as "1 warning" and a version from before parts (no warnings field) without a badge', async () => {
    const old = version('v1', 1, { active: true });
    delete (old as Partial<typeof old>).warnings;
    await renderSite('/s1?tab=versions', { versions: [version('v2', 2, { warnings: ['one'] }), old] });
    const row2 = (await screen.findByText('Version 2')).closest('tr') as HTMLElement;
    expect(within(row2).getByText('1 warning')).toBeTruthy();
    expect(within((screen.getByText('Version 1')).closest('tr') as HTMLElement).queryByText(/warning/)).toBeNull();
  });
});
