// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite, ALL, WITH_THEMES } from './test/mount';
import { detail, previewOf, theme, themesOverride, type ThemesFake } from './test/themesFake';

afterEach(unmountSite);

const open = (fake: ThemesFake, permissions = WITH_THEMES, path = '/?view=themes') => renderSite(path, { override: themesOverride(fake) }, permissions);
const calls = (s: Awaited<ReturnType<typeof renderSite>>['site'], method: string, part: string) => s.calls.filter(c => c.method === method && c.path.includes(part));

describe('the Themes tab of the site list', () => {
  it('is offered only with site:themes', async () => {
    await open({ themes: [] }, ALL, '/');
    await screen.findByRole('heading', { name: /Sites/ });
    expect(screen.queryByRole('tab', { name: 'Themes' })).toBeNull();
  });

  it('opens from the tab and lists a card per theme: name, version, who made it, Built-in and Script badges, use', async () => {
    const { fake } = await open({ themes: [theme('harbor', { name: 'Harbor', builtin: true, source: 'bundled', hasScripts: true, usedBy: 2, version: '1.2.0' }), theme('plain', { name: 'Plain', description: 'Quiet' })] }, WITH_THEMES, '/');
    fireEvent.click(await screen.findByRole('tab', { name: 'Themes' }));
    expect(fake.state.path).toContain('view=themes');
    const harbor = (await screen.findByRole('button', { name: 'Open Harbor' })).closest('li') as HTMLElement;
    expect(harbor.textContent).toContain('Built-in');
    expect(harbor.textContent).toContain('Script');
    expect(harbor.textContent).toContain('Version 1.2.0');
    expect(harbor.textContent).toContain('Used by 2 sites');
    const plain = (await screen.findByRole('button', { name: 'Open Plain' })).closest('li') as HTMLElement;
    expect(plain.textContent).not.toContain('Built-in');
    expect(plain.textContent).toContain('Not used yet');
  });

  it('has a real empty state with Upload theme, and "no match" for a search', async () => {
    await open({ themes: [] });
    expect(await screen.findByText('No themes installed yet')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Upload theme' }).length).toBeGreaterThan(0);
    unmountSite();
    await open({ themes: [theme('a')] }, WITH_THEMES, '/?view=themes&q=zzz');
    expect(await screen.findByText(/No theme matches “zzz”/)).toBeTruthy();
  });

  it('is paginated with the page in the address, and the search is in the address too', async () => {
    const themes = Array.from({ length: 25 }, (_, i) => theme(`t${String(i + 1).padStart(2, '0')}`, { name: `Look ${i + 1}` }));
    const { fake, site } = await open({ themes });
    await screen.findByRole('button', { name: 'Open Look 1' });
    expect(screen.queryByRole('button', { name: 'Open Look 25' })).toBeNull();
    expect(site.calls.some(c => c.path.includes('/themes') && c.path.includes('size=20'))).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await screen.findByRole('button', { name: 'Open Look 25' });
    expect(fake.state.path).toContain('page=2');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search themes' }), { target: { value: 'Look 7' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search themes' }), { key: 'Enter' });
    await waitFor(() => expect(fake.state.path).toContain('q=Look'));
    expect(fake.state.path).not.toContain('page=2');
  });
});

describe('theme details and the live preview', () => {
  it('shows what the theme contains and the script state the server decides', async () => {
    const t = theme('ember', { name: 'Ember', hasScripts: true, scriptsActive: false });
    await open({ themes: [t], details: { ember: detail(t, { schemes: [{ id: 'dark', name: 'Night', primary: '#ff0000', background: '#000000' }], sites: [{ id: 's1', name: 'Docs' }] }) } }, WITH_THEMES, '/?view=themes&theme=ember');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Ready pages').nextSibling?.textContent).toBe('3');
    expect(within(dialog).getByText('Header and footer designs')).toBeTruthy();
    expect(within(dialog).getByText('Night', { selector: 'dd' })).toBeTruthy();
    expect((await within(dialog).findByTestId('script-state')).getAttribute('data-state')).toBe('off');
    expect(within(dialog).getByText('Docs')).toBeTruthy();
  });

  it('puts the server preview in a srcdoc frame: the server sandbox unchanged, the csp first in the head, never allow-same-origin with allow-scripts', async () => {
    const t = theme('ember');
    const { site } = await open({ themes: [t], preview: previewOf({ sandbox: 'allow-scripts allow-same-origin', csp: "default-src 'none'; script-src https://x.test/a.js", scripts: 'run' }) }, WITH_THEMES, '/?view=themes&theme=ember');
    const frame = (await screen.findByTitle(/The home page of the theme Theme ember/)) as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    const doc = frame.getAttribute('srcdoc') ?? '';
    expect(doc.indexOf('Content-Security-Policy')).toBeGreaterThan(-1);
    expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf('<title>'));
    expect(doc.match(/Content-Security-Policy/g)?.length).toBe(1);
    // the theme's own page, not a site's: the route of the theme, no site content
    const asked = calls(site, 'POST', '/themes/ember/preview')[0];
    expect(asked.body).toMatchObject({ page: 'home', mode: 'light' });
    expect(calls(site, 'POST', '/sites/')).toHaveLength(0);
  });

  it('does not add a second policy when the page carries one', async () => {
    const html = '<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>x</title></head><body>hi</body></html>';
    await open({ themes: [theme('ember')], preview: previewOf({ html, csp: "default-src 'none'" }) }, WITH_THEMES, '/?view=themes&theme=ember');
    const frame = (await screen.findByTitle(/of the theme/)) as HTMLIFrameElement;
    expect(frame.getAttribute('srcdoc')?.match(/Content-Security-Policy/g)?.length).toBe(1);
  });

  it('says when the theme script is not run on this server, and keeps the frame without scripts', async () => {
    await open({ themes: [theme('ember', { hasScripts: true })], preview: previewOf({ scripts: 'off', sandbox: '' }) }, WITH_THEMES, '/?view=themes&theme=ember');
    expect((await screen.findByTestId('scripts-off-note')).textContent).toContain('not run on this server');
    expect((screen.getByTitle(/of the theme/) as HTMLIFrameElement).getAttribute('sandbox')).toBe('');
  });

  it('switches the colour scheme (a new preview with the scheme) and the device', async () => {
    const t = theme('ember');
    const { site } = await open({ themes: [t], details: { ember: detail(t, { schemes: [{ id: 'dark', name: 'Night', primary: '#ff0000', background: '#000000' }] }) } }, WITH_THEMES, '/?view=themes&theme=ember');
    await screen.findByTitle(/of the theme/);
    fireEvent.click(screen.getByRole('button', { name: 'Night' }));
    await waitFor(() => expect(calls(site, 'POST', '/themes/ember/preview').some(c => (c.body as { scheme?: string }).scheme === 'dark')).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Phone' }));
    expect(screen.getByTestId('scaled-preview').getAttribute('data-device')).toBe('phone');
  });

  it('explains a preview that is too large, with a retry', async () => {
    await open({ themes: [theme('ember')], preview: () => json({ error: 'too big', code: 'preview_too_large' }, 413) }, WITH_THEMES, '/?view=themes&theme=ember');
    expect(await screen.findByText('The preview could not be made')).toBeTruthy();
    expect(screen.getByText(/too large to preview/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('upload', () => {
  const file = (name = 'harbor.zip') => new File(['zip'], name, { type: 'application/zip' });
  const choose = async (f: File) => {
    fireEvent.click(await screen.findAllByRole('button', { name: 'Upload theme' }).then(b => b[0]));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Choose a file'), { target: { files: [f] } });
    return dialog;
  };

  it('checks first and lists the errors with the file they are in; Install stays disabled', async () => {
    const { site } = await open({ themes: [theme('a')], check: { ok: false, manifest: null, errors: [{ path: 'blocks/hours.html', code: 'bare_less_than', message: 'A bare < is not allowed' }], warnings: [{ path: 'theme.json', code: 'x', message: 'No licence' }] } });
    const dialog = await choose(file());
    expect(await within(dialog).findByText('A bare < is not allowed')).toBeTruthy();
    expect(within(dialog).getByText('File: blocks/hours.html')).toBeTruthy();
    expect(within(dialog).getByText('No licence')).toBeTruthy();
    expect((within(dialog).getByRole('button', { name: 'Install' }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls(site, 'POST', '/themes/upload')).toHaveLength(0);
  });

  it('refuses a file that is not a zip before asking the server', async () => {
    const { site } = await open({ themes: [] });
    const dialog = await choose(file('notes.txt'));
    expect(await within(dialog).findByText('This is not a .zip file.')).toBeTruthy();
    expect(calls(site, 'POST', '/themes/check')).toHaveLength(0);
  });

  it('installs a new valid theme without confirmations', async () => {
    const { site } = await open({ themes: [] });
    const dialog = await choose(file());
    await within(dialog).findByText(/is a valid theme/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Install' }));
    await waitFor(() => expect(calls(site, 'POST', '/themes/upload')).toHaveLength(1));
    expect(calls(site, 'POST', '/themes/upload')[0].path).not.toContain('replace=1');
  });

  it('needs the replace tick over an installed theme and the downgrade tick for an older version, and sends both flags', async () => {
    const manifest = { id: 'harbor', name: 'Harbor', version: '1.0.0' } as never;
    const { site } = await open({ themes: [theme('harbor')], check: { ok: true, manifest, errors: [], warnings: [], replaces: { id: 'harbor', version: '2.0.0', source: 'upload', usedBy: 3 } } });
    const dialog = await choose(file());
    await within(dialog).findByText(/Version 2.0.0 of this theme is installed \(3 sites use it\)/);
    const install = within(dialog).getByRole('button', { name: 'Install' }) as HTMLButtonElement;
    expect(install.disabled).toBe(true);
    fireEvent.click(within(dialog).getByLabelText('Replace the installed version'));
    expect(install.disabled).toBe(true);
    fireEvent.click(within(dialog).getByLabelText(/older than the installed one/));
    expect(install.disabled).toBe(false);
    fireEvent.click(install);
    await waitFor(() => expect(calls(site, 'POST', '/themes/upload')).toHaveLength(1));
    expect(calls(site, 'POST', '/themes/upload')[0].path).toMatch(/replace=1/);
    expect(calls(site, 'POST', '/themes/upload')[0].path).toMatch(/downgrade=1/);
  });

  it('shows the server refusal in the dialog and keeps it open', async () => {
    await open({ themes: [], upload: json({ error: 'x', code: 'theme_builtin' }, 409) });
    const dialog = await choose(file());
    await within(dialog).findByText(/is a valid theme/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Install' }));
    expect(await within(dialog).findByText(/built-in theme cannot be removed/)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('download and delete', () => {
  const menu = async (name: string, item: string) => {
    const card = (await screen.findByRole('button', { name: `Open ${name}` })).closest('li') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: `More actions for ${name}` }));
    fireEvent.click(await screen.findByRole('menuitem', { name: item }));
  };

  it('does not offer Delete for a built-in theme (card menu and details say why)', async () => {
    const { site } = await open({ themes: [theme('harbor', { name: 'Harbor', builtin: true, source: 'bundled' })] });
    const card = (await screen.findByRole('button', { name: 'Open Harbor' })).closest('li') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'More actions for Harbor' }));
    await screen.findByRole('menuitem', { name: 'Download' });
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.click(within(card).getByRole('button', { name: 'Open Harbor' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Built-in themes cannot be deleted.')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(calls(site, 'DELETE', '/themes/')).toHaveLength(0);
  });

  it('confirms, deletes and refreshes', async () => {
    const { site } = await open({ themes: [theme('plain', { name: 'Plain' })] });
    await menu('Plain', 'Delete');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete theme' }));
    await waitFor(() => expect(calls(site, 'DELETE', '/themes/plain')).toHaveLength(1));
  });

  it('names the sites when a theme is still in use', async () => {
    await open({ themes: [theme('plain', { name: 'Plain' })], remove: json({ error: 'in use', code: 'theme_in_use', sites: [{ id: 's1', name: 'Docs' }, { id: 's2', name: 'Blog' }] }, 409) });
    await menu('Plain', 'Delete');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete theme' }));
    expect(await screen.findByText(/These sites use this theme: Docs, Blog/)).toBeTruthy();
  });

  it('downloads the zip', async () => {
    const { site } = await open({ themes: [theme('plain', { name: 'Plain' })] });
    (URL as unknown as { createObjectURL: unknown }).createObjectURL ??= () => 'blob:x';
    await menu('Plain', 'Download');
    await waitFor(() => expect(calls(site, 'GET', '/themes/plain/download')).toHaveLength(1));
  });
});

describe('the review fixes', () => {
  const ember = theme('ember');
  const rich = detail(ember, { schemes: [{ id: 'ember', name: 'Ember', primary: '#0055ff', background: '#ffffff' }, { id: 'night', name: 'Night', primary: '#f00', background: '#000' }] });

  it('shows each scheme once, marks the default one and starts on it', async () => {
    await open({ themes: [ember], details: { ember: rich } }, WITH_THEMES, '/?view=themes&theme=ember');
    const dialog = await screen.findByRole('dialog');
    const group = await within(dialog).findByRole('group', { name: 'Colour scheme' });
    const chips = within(group).getAllByRole('button');
    expect(chips.map(c => c.getAttribute('title'))).toEqual(['Ember', 'Night']);
    expect(chips[0].textContent).toContain('default');
    expect(chips[0].getAttribute('aria-pressed')).toBe('true');
    expect(chips[1].getAttribute('aria-pressed')).toBe('false');
  });

  it('switches between the theme’s ready pages', async () => {
    const { site } = await open({ themes: [ember], details: { ember: rich } }, WITH_THEMES, '/?view=themes&theme=ember');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(await within(dialog).findByRole('combobox', { name: 'Page' }), { target: { value: 'pricing' } });
    await waitFor(() => expect(calls(site, 'POST', '/themes/ember/preview').some(c => (c.body as { page?: string }).page === 'pricing')).toBe(true));
  });

  it('forces the colour mode it names: Dark sends mode dark, Light back', async () => {
    const { site } = await open({ themes: [ember] }, WITH_THEMES, '/?view=themes&theme=ember');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Dark' }));
    await waitFor(() => expect(calls(site, 'POST', '/themes/ember/preview').some(c => (c.body as { mode?: string }).mode === 'dark')).toBe(true));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Light' }));
    await waitFor(() => expect(calls(site, 'POST', '/themes/ember/preview').filter(c => (c.body as { mode?: string }).mode === 'light').length).toBeGreaterThan(1));
  });

  it('shows Built-in once on a card (the badge) and the scheme dots with the use in the footer', async () => {
    await open({ themes: [theme('harbor', { name: 'Harbor', builtin: true, source: 'bundled', usedBy: 2, schemes: [{ id: 'a', name: 'A', primary: '#f00', background: '#fff' }, { id: 'b', name: 'B', primary: '#00f', background: '#000' }] })] });
    const card = (await screen.findByRole('button', { name: 'Open Harbor' })).closest('li') as HTMLElement;
    expect((card.textContent?.match(/Built-in/g) ?? []).length).toBe(1);
    expect(within(card).getByTestId('scheme-dots').children).toHaveLength(2);
    expect(card.textContent).toContain('Used by 2 sites');
  });

  it('puts the page, the scheme chips, Light/Dark and the devices on one toolbar row', async () => {
    await open({ themes: [ember], details: { ember: rich } }, WITH_THEMES, '/?view=themes&theme=ember');
    const dialog = await screen.findByRole('dialog');
    const bar = await within(dialog).findByTestId('scaled-preview-toolbar');
    expect(within(bar).getByRole('combobox', { name: 'Page' })).toBeTruthy();
    expect(within(bar).getByRole('group', { name: 'Colour scheme' })).toBeTruthy();
    expect(within(bar).getByRole('group', { name: 'Colour mode' })).toBeTruthy();
    // the device toggle is a sibling of the toolbar in the same row
    expect(bar.parentElement?.querySelector('[role="group"][aria-label*="theme"]')).toBeTruthy();
  });
});
