// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite, ALL } from './test/mount';
import { page, site, submission, form, flow } from './test/server';
import { action, actionsOverride, recipe, RECIPES } from './test/actionsFake';

afterEach(unmountSite);

describe('the theme script is off: a plain line says why', () => {
  it('on the Theme tab and the Scripts screen, for the server setting and for the site’s own scripts', async () => {
    await renderSite('/s1?tab=theme', { sites: [site('s1', { themeScripts: { runs: false, reason: 'policy' } })] }, ALL);
    expect((await screen.findByTestId('theme-script-note')).textContent).toContain('this server does not let theme scripts run');
    unmountSite();
    await renderSite('/s1?tab=settings&section=scripts', { sites: [site('s1', { themeScripts: { runs: false, reason: 'site_scripts' } })] }, ALL);
    expect((await screen.findByTestId('theme-script-note')).textContent).toContain('this site has scripts of its own');
  });

  it('says nothing when the script runs or the theme has none', async () => {
    await renderSite('/s1?tab=theme', { sites: [site('s1', { themeScripts: { runs: true, reason: null } })] }, ALL);
    await screen.findByRole('heading', { name: 'Site s1' });
    expect(screen.queryByTestId('theme-script-note')).toBeNull();
    unmountSite();
    await renderSite('/s1?tab=theme', { sites: [site('s1', { themeScripts: { runs: false, reason: 'none' } })] }, ALL);
    await screen.findByRole('heading', { name: 'Site s1' });
    expect(screen.queryByTestId('theme-script-note')).toBeNull();
  });
});

describe('recipes', () => {
  const hero = page('p1', { slug: '', path: '/', title: 'Home', document: { version: 1, blocks: [{ id: 'hero1', type: 'hero', settings: { title: 'Hello', primaryLabel: 'Go' } }] } });
  const open = async (fake: Parameters<typeof actionsOverride>[0], extra: object = {}) => {
    await renderSite('/s1/pages/p1', { ...extra, sites: [site('s1', { homePageId: 'p1' })], pages: [hero], override: actionsOverride(fake) }, ALL);
    fireEvent.click(await screen.findByRole('treeitem', { name: /Hero/ }));
    fireEvent.click((await screen.findAllByRole('combobox', { name: /Type/ }))[0]);
    fireEvent.click(await screen.findByRole('option', { name: 'Do something' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose what happens' }));
    return screen.findByRole('dialog');
  };

  it('shows add-row as "Coming soon", disabled, with no error', async () => {
    const dialog = await open({ recipes: [recipe('add-row', { label: 'Add a row', needs: [{ plugin: 'flows', installed: true, allowed: false, hint: 'no flow step writes rows yet' }] }), ...RECIPES.slice(0, 1)] });
    const card = within(dialog).getByRole('button', { name: /Add a row/ }) as HTMLButtonElement;
    expect(card.disabled).toBe(true);
    // the badge is inside the disabled card
    expect(within(card).getByText('Coming soon')).toBeTruthy();
    expect(within(dialog).queryByText(/no flow step writes rows yet/)).toBeNull();
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });

  it('shows what the server says is wrong under each field (invalid_params), and clears it when the field changes', async () => {
    const fake = { actions: [action('a-new')], fromRecipe: () => json({ error: 'invalid', code: 'invalid_params', errors: [{ field: 'to', message: 'That address is not accepted' }] }, 400) };
    const dialog = await open(fake);
    fireEvent.click(within(dialog).getByRole('button', { name: /Email me/ }));
    const form1 = await screen.findByRole('dialog');
    fireEvent.change(within(form1).getByLabelText(/^Send to/), { target: { value: 'sales@example.com' } });
    fireEvent.click(await within(form1).findByRole('button', { name: 'Use this' }));
    expect(await within(form1).findByText('That address is not accepted')).toBeTruthy();
    expect(within(form1).getByText('Fix the fields marked below.')).toBeTruthy();
    fireEvent.change(within(form1).getByLabelText(/^Send to/), { target: { value: 'other@example.com' } });
    expect(within(form1).queryByText('That address is not accepted')).toBeNull();
  });

  it('says a flow is unknown (unknown_flow)', async () => {
    const fake = { actions: [], recipes: [recipe('run-flow', { label: 'Run one of my flows', fields: [{ name: 'flow', label: 'Flow', type: 'flow', required: true }] })], fromRecipe: () => json({ error: 'x', code: 'unknown_flow' }, 400) };
    const dialog = await open(fake, { flows: { items: [flow('n1', { title: 'Mine' })] } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Run one of my flows/ }));
    const form1 = await screen.findByRole('dialog');
    const select = within(form1).getByLabelText(/^Flow/) as HTMLSelectElement;
    await waitFor(() => expect(within(select).getByRole('option', { name: 'Mine' })).toBeTruthy());
    fireEvent.change(select, { target: { value: 'n1' } });
    fireEvent.click(within(form1).getByRole('button', { name: 'Use this' }));
    await waitFor(() => expect(within(form1).getAllByText(/does not exist, or you may not use it/).length).toBeGreaterThan(0));
  });
});

describe('bulk statuses', () => {
  const rows = [submission('x1'), submission('x2')];
  const at = '/s1?tab=forms&form=f1';

  it('uses the server’s one call when it has it', async () => {
    const calls: Array<{ route: string; body: unknown }> = [];
    const ctx = await renderSite(at, { submissions: rows, forms: [form('f1')], override: (m: string, route: string, body: unknown) => {
      if (m === 'POST' && route === '/sites/s1/forms/f1/submissions/status') { calls.push({ route, body }); return json({ changed: 2, failed: [] }); }
      return undefined;
    } }, ALL);
    await screen.findByText('x1@example.com');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(calls).toEqual([{ route: '/sites/s1/forms/f1/submissions/status', body: { ids: ['x1', 'x2'], status: 'rejected' } }]));
    expect(ctx.site.calls.filter(c => c.method === 'PATCH')).toHaveLength(0);
  });

  it('falls back to one request each on a server without it', async () => {
    const ctx = await renderSite(at, { submissions: rows, forms: [form('f1')] }, ALL);
    await screen.findByText('x1@example.com');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(ctx.site.state.submissions.map(s => s.status)).toEqual(['rejected', 'rejected']));
  });
});

describe('a block pack that needs the live page’s origin while the theme script is sandboxed', () => {
  const W = { code: 'pack_needs_origin', params: { block: 'weather', pack: 'weather-pack', theme: 'Aurora' } };
  const SENTENCE = 'The block weather cannot load its data on the live page while the script of the theme Aurora is sandboxed. Trust the theme or switch its script off.';

  it('is a warning line per block on the Theme tab and the Scripts screen, translated from the code', async () => {
    await renderSite('/s1?tab=theme', { sites: [site('s1', { packWarnings: [W, { ...W, params: { ...W.params, block: 'map' } }] })] }, ALL);
    const list = await screen.findByTestId('pack-warnings');
    expect(within(list).getAllByRole('listitem').map(li => li.textContent)).toEqual([SENTENCE, SENTENCE.replace('block weather', 'block map')]);
    unmountSite();
    await renderSite('/s1?tab=settings&section=scripts', { sites: [site('s1', { packWarnings: [W] })] }, ALL);
    expect((await screen.findByTestId('pack-warnings')).textContent).toBe(SENTENCE);
  });

  it('shows nothing when the server sends none or a code it does not know', async () => {
    await renderSite('/s1?tab=theme', { sites: [site('s1', { packWarnings: [{ code: 'something_new', params: {} }] })] }, ALL);
    await screen.findByRole('region', { name: /theme/i }).catch(() => undefined);
    expect(screen.queryByTestId('pack-warnings')).toBeNull();
  });

  it('is in the publish dialog, and a publish warning with a code: prefix is translated the same way', async () => {
    await renderSite('/s1?tab=pages', { sites: [site('s1', { packWarnings: [W] })], publishWarnings: ['pack_needs_origin: The block weather (weather-pack) cannot load its data on this page while the script of the theme "Aurora" is sandboxed; trust the theme or switch its script off', 'other_code: left as it is'] }, ALL);
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Publish site…' }));
    const d = await screen.findByRole('dialog');
    expect(within(d).getByTestId('pack-warnings').textContent).toBe(SENTENCE);
    fireEvent.click(within(d).getByRole('button', { name: /^Publish (site|\d+ pages?)$/ }));
    const done = await screen.findByRole('dialog', { name: /is live/ });
    const items = within(within(done).getByRole('list', { name: 'Build warnings' })).getAllByRole('listitem').map(li => li.textContent);
    expect(items).toEqual([SENTENCE, 'other_code: left as it is']);
  });
});
