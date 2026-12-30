// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { catalog, type Catalog } from '@qodalis/site-engine';
import BlockLibrary from './editor/BlockLibrary';
import { localErrors } from './editor/fieldValue';
import { docOf } from './editor/testing';
import { renderSite, unmountSite, WITH_THEMES } from './test/mount';
import { site } from './test/server';
import { detail, theme, themesOverride } from './test/themesFake';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  unmountSite();
});

const own = (type: string, title: string, source: { kind: 'theme' | 'pack'; id: string }, fields: Catalog['blocks'][number]['fields'] = []): Catalog['blocks'][number] => ({ type, title, category: 'content', fields, source, group: 'Other' });
const withOwn: Catalog = {
  ...catalog,
  blocks: [...catalog.blocks, own('harbor:hours', 'Opening hours', { kind: 'theme', id: 'harbor' }), own('weather:forecast', 'Forecast', { kind: 'pack', id: 'weather' })],
};

describe('the block library with a theme', () => {
  it('lists the theme’s own blocks under "From the theme" and a plugin’s under its name, not in the categories', () => {
    render(<BlockLibrary catalog={withOwn} doc={docOf()} selectedId={null} onAdd={vi.fn()} />);
    const fromTheme = within(screen.getByRole('group', { name: 'From the theme' }));
    expect(fromTheme.getByRole('button', { name: /Opening hours/ })).toBeTruthy();
    const fromPack = within(screen.getByRole('group', { name: 'From weather' }));
    expect(fromPack.getByRole('button', { name: /Forecast/ })).toBeTruthy();
    const content = within(screen.getByRole('group', { name: 'Content' }));
    expect(content.queryByRole('button', { name: /Opening hours/ })).toBeNull();
    expect(content.queryByRole('button', { name: /Forecast/ })).toBeNull();
  });

  it('adds an own block like any other', () => {
    const onAdd = vi.fn();
    render(<BlockLibrary catalog={withOwn} doc={docOf()} selectedId={null} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole('button', { name: /Opening hours/ }));
    expect(onAdd).toHaveBeenCalledWith('harbor:hours');
  });

  it('offers the theme’s sections in their own group, filtered by the search, and tells onAdd the section', () => {
    const onAdd = vi.fn();
    render(<BlockLibrary catalog={catalog} doc={docOf()} selectedId={null} onAdd={vi.fn()} themeSections={{ themeName: 'Harbor', sections: [{ id: 'pricing-table', title: 'Pricing table' }, { id: 'team', title: 'Team' }], onAdd }} />);
    const sections = within(screen.getByRole('group', { name: 'Sections of Harbor' }));
    fireEvent.click(sections.getByRole('button', { name: 'Add the section Pricing table' }));
    expect(onAdd).toHaveBeenCalledWith('pricing-table');
    fireEvent.change(screen.getByRole('searchbox', { name: /search/i }), { target: { value: 'team' } });
    expect(sections.queryByRole('button', { name: 'Add the section Pricing table' })).toBeNull();
    expect(sections.getByRole('button', { name: 'Add the section Team' })).toBeTruthy();
  });

  it('has no theme group without sections', () => {
    render(<BlockLibrary catalog={catalog} doc={docOf()} selectedId={null} onAdd={vi.fn()} />);
    expect(screen.queryByTestId('library-theme-sections')).toBeNull();
  });
});

describe('anchorRef fields', () => {
  const field = { name: 'target', label: 'Target', type: 'anchorRef' as const };
  it('accepts an anchor name and refuses anything else', () => {
    expect(localErrors(field as never, 'about-us')).toBeNull();
    expect(localErrors(field as never, '#about')).toEqual({ key: 'form.error.anchor' });
    expect(localErrors(field as never, 'About Us')).toEqual({ key: 'form.error.anchor' });
    expect(localErrors(field as never, 'x'.repeat(65))).not.toBeNull();
  });
});

describe('Pages → From the theme', () => {
  const ember = theme('ember', { name: 'Ember' });
  const withContent = detail(ember);
  withContent.manifest = { ...withContent.manifest, pages: ['home', 'pricing'], sections: ['team'] } as never;

  async function open(extra: Record<string, unknown> = {}, siteExtra: Record<string, unknown> = { themeId: 'ember' }) {
    const added: Array<Record<string, unknown>> = [];
    const themes = themesOverride({ themes: [ember], details: { ember: withContent } });
    const r = await renderSite('/s1?tab=pages', {
      sites: [site('s1', { homePageId: 'p1', ...siteExtra })],
      override: (method, route, body, query) => {
        if (method === 'POST' && route === '/sites/s1/theme/add') {
          added.push(body as Record<string, unknown>);
          return json({ pages: [{ id: 'n1', title: 'Pricing', slug: 'pricing' }], parts: [], warnings: ['form_created: a Contact form was made'], ...extra }, 201);
        }
        return themes(method, route, body, query);
      },
    }, WITH_THEMES);
    return { ...r, added };
  }

  it('lists the site’s theme pages (all on) and sections (off), and adds the chosen ones', async () => {
    const { added } = await open();
    fireEvent.click(await screen.findByRole('button', { name: 'From the theme' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByLabelText('Pricing');
    expect((within(dialog).getByLabelText('Pricing') as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByLabelText('Team') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(within(dialog).getByLabelText('Home'));
    fireEvent.click(within(dialog).getByLabelText('Team'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(added).toHaveLength(1));
    expect(added[0]).toEqual({ themeId: 'ember', pages: ['pricing'], sections: ['team'] });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('lets a site on the built-in look pick the theme first, and keeps Add off while nothing is ticked', async () => {
    await open({}, { themeId: 'base' });
    fireEvent.click(await screen.findByRole('button', { name: 'From the theme' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('combobox')).toBeTruthy();
    await within(dialog).findByLabelText('Pricing');
    fireEvent.click(within(dialog).getByLabelText('Home'));
    fireEvent.click(within(dialog).getByLabelText('Pricing'));
    expect((within(dialog).getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the server refusal in the dialog', async () => {
    const themes = themesOverride({ themes: [ember], details: { ember: withContent } });
    await renderSite('/s1?tab=pages', {
      sites: [site('s1', { homePageId: 'p1', themeId: 'ember' })],
      override: (m, r, b, q) => (m === 'POST' && r === '/sites/s1/theme/add' ? json({ error: 'x', code: 'unknown_theme_page' }, 400) : themes(m, r, b, q)),
    }, WITH_THEMES);
    fireEvent.click(await screen.findByRole('button', { name: 'From the theme' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByLabelText('Pricing');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('The theme has no such ready page.')).toBeTruthy();
  });

  it('is not offered without site:edit', async () => {
    await renderSite('/s1?tab=pages', { sites: [site('s1', { homePageId: 'p1' })] }, ['site:read']);
    await screen.findByRole('heading', { level: 2 });
    expect(screen.queryByRole('button', { name: 'From the theme' })).toBeNull();
  });
});

describe('the catalogue of a site', () => {
  it('is asked for with the site, so the theme’s own blocks come with it', async () => {
    const { site: server } = await renderSite('/s1/pages/p1', { sites: [site('s1', { homePageId: 'p1' })] }, WITH_THEMES);
    await waitFor(() => expect(server.calls.some(c => c.path.includes('/catalog') && c.path.includes('site=s1'))).toBe(true));
  });
});

describe('the editor’s theme sections', () => {
  it('adds the section to the site once and inserts a shared block that shows it', async () => {
    const ember = theme('ember', { name: 'Ember' });
    const d = detail(ember);
    d.manifest = { ...d.manifest, sections: ['team'] } as never;
    const themes = themesOverride({ themes: [ember], details: { ember: d } });
    const added: unknown[] = [];
    const { site: server } = await renderSite('/s1/pages/p1', {
      sites: [site('s1', { homePageId: 'p1', themeId: 'ember' })],
      override: (m, r, b, q) => {
        if (m === 'POST' && r === '/sites/s1/theme/add') {
          added.push(b);
          return json({ pages: [], parts: [{ id: 'part9', kind: 'shared', name: 'Ember: Team' }], warnings: [] }, 201);
        }
        return themes(m, r, b, q);
      },
    }, WITH_THEMES);
    fireEvent.click(await screen.findByRole('tab', { name: 'Blocks' }));
    const button = await screen.findByRole('button', { name: 'Add the section Team' });
    fireEvent.click(button);
    await waitFor(() => expect(added).toEqual([{ themeId: 'ember', sections: ['team'] }]));
    // the document gained a shared block that shows the new part (the editor saves it as the draft)
    await waitFor(() => expect(document.querySelector('[data-block-type="shared"], [data-testid="outline"] [data-type="shared"]') ?? screen.queryByText(/Shared block/i)).toBeTruthy());
    expect(server.calls.filter(c => c.path.endsWith('/theme/add'))).toHaveLength(1);
  });
});
