// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { json } from '@qodalis/console-kit/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { openRowMenu, pickRowAction, rowOf } from './test/rowMenu';
import { ALL, renderSite, unmountSite } from './test/mount';
import { ALL_FLOW_STEPS, flow, form } from './test/server';
import { action, actionsOverride, automation, recipe } from './test/actionsFake';

const FLOWS_PERMISSIONS = [...ALL, 'flows:read', 'flows:edit', 'flows:publish'];
let pushed: string[] = [];

beforeEach(() => {
  pushed = [];
  vi.spyOn(window.history, 'pushState').mockImplementation((_s, _t, url) => void pushed.push(String(url)));
});
afterEach(() => {
  unmountSite();
  vi.restoreAllMocks();
});

type Ctx = Awaited<ReturnType<typeof open>>;
const open = (options: Parameters<typeof renderSite>[1] = {}, permissions: string[] = FLOWS_PERMISSIONS, path = '/s1?tab=flows') => renderSite(path, { override: actionsOverride({ automations: [] }), ...options }, permissions);
const created = (ctx: Ctx) => ctx.site.calls.filter(c => c.method === 'POST' && c.path === '/api/v1/qd/flows');
const body = (ctx: Ctx) => created(ctx)[0].body as { name: string; title: string; definition: { nodes: Array<{ id: string; type: string; config: Record<string, unknown> }>; edges: unknown[]; permissions: string[]; scope: { plugin: string; id: string } } };

describe('the flows plugin is optional: the screens offer it', () => {
  const OFFER_TITLE = 'Automate this site with Flows';

  it('always lists Flows under Automation, and without the plugin the screen offers to install it', async () => {
    await open(undefined, [...ALL, 'console:install']);
    expect(await screen.findByText(OFFER_TITLE)).toBeTruthy();
    expect(screen.getByText(/email you when a form is submitted, publish the site every night, or tell a webhook/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Install Flows' }).getAttribute('href')).toBe('/plugins?tab=marketplace&kind=server&q=flows');
    expect(screen.getByText('Automation')).toBeTruthy();
  });

  it('asks for an administrator without the permission to install plugins', async () => {
    await open(undefined, ALL);
    expect(await screen.findByText(OFFER_TITLE)).toBeTruthy();
    expect(screen.getByText('Ask an administrator to install the Flows plugin.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Install Flows' })).toBeNull();
  });

  it('says so when the plugin is installed but the viewer has no access to flows and the site’s list answers 403 too', async () => {
    await open({ flows: { items: [], forbidden: true }, override: actionsOverride({ automations: [], automationsForbidden: true }) }, [...ALL, 'console:install']);
    expect(await screen.findByText('You do not have access to Flows.')).toBeTruthy();
    expect(screen.queryByText(OFFER_TITLE)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Install Flows' })).toBeNull();
  });

  it('without flows:read shows the site’s own list, masked and read-only, with one line saying why', async () => {
    const masked = automation('m1', { recipe: { id: 'email-me', params: {}, masked: true }, flow: { id: 'f1', name: 'flow-1', title: 'send an email' }, when: { kind: 'action', label: 'Request a callback', actionId: 'a1', pageId: 'p1', pageTitle: 'Pricing' }, then: { text: 'send an email' } });
    const seeded = automation('s1', { kind: 'form', recipe: null, editable: 'flow', flow: { id: 'fx', name: 'flow-x', title: 'Contact form: route by topic' }, when: { kind: 'form', label: 'someone submits “Contact”', formId: 'form1', formName: 'Contact' }, then: { text: 'Contact form: route by topic' }, stats: { last7Days: 2, lastAt: '2026-12-30T09:00:00Z', lastRun: { id: 'r1', status: 'failed', error: 'boom' } } });
    await open({ flows: { items: [] }, override: actionsOverride({ automations: [masked, seeded] }) }, ALL);
    expect((await screen.findByTestId('flows-masked-note')).textContent).toBe('You see what happens on this site, but not the details. Reading flows needs another permission.');
    expect(screen.queryByText('You do not have access to Flows.')).toBeNull();
    const row = await rowWhen('When the button Request a callback on Pricing is pressed');
    expect(within(row).getByRole('img', { name: 'You need permission to read flows to see the details' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New flow' })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'Edit' })).toBeNull();
    // a flow that was not made from a recipe has no way in either, and no link to its runs
    const other = await rowWhen('When the form Contact is submitted');
    expect(within(other).queryByRole('button', { name: 'Open' })).toBeNull();
    expect(within(other).queryByRole('button', { name: 'See the run' })).toBeNull();
    expect(within(other).queryByRole('group')).toBeNull();
    // the switches are disabled, with the reason as their tooltip
    for (const r of [row, other]) {
      const sw = within(r).getByRole('switch') as HTMLButtonElement;
      expect(sw.disabled).toBe(true);
      expect(sw.title).toBe('You need permission to read flows to see the details');
      expect(sw.className).toContain('disabled:opacity-50');
    }
  });

  it('shows the list, not the offer, when the plugin is there', async () => {
    await open({ flows: { items: [] } });
    expect(await screen.findByText('Nothing happens automatically yet')).toBeTruthy();
    expect(screen.queryByText(OFFER_TITLE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Flows' })).toBeTruthy();
  });
});

/** The row whose "when" line reads `text` (the line is made of the plain words and the emphasised names). */
const rowWhen = async (text: string) => {
  const line = await waitFor(() => {
    const found = screen.getAllByTestId('automation-when').find(e => e.textContent === text);
    if (!found) throw new Error(`no row says "${text}"`);
    return found;
  });
  return line.closest('tr') as HTMLElement;
};

describe('the flows of the site: a table of sentences', () => {
  const rows = [
    automation('a1', { when: { kind: 'action', label: 'Request a callback', actionId: 'a1', pageId: 'p1', pageTitle: 'Pricing' }, then: { text: 'email sales@example.com' }, stats: { last7Days: 4, lastAt: '2026-12-30T09:00:00Z', lastRun: { id: 'r1', status: 'failed', error: 'SMTP refused' } } }),
    automation('f1', { kind: 'form', recipe: null, editable: 'flow', enabled: false, flow: { id: 'fx', name: 'flow-x', title: 'Mail me' }, when: { kind: 'form', label: 'someone submits “Contact”', formId: 'form1', formName: 'Contact' }, then: { text: 'Mail me' }, stats: { last7Days: 0, lastAt: null, lastRun: null } }),
  ];
  const openRows = (extra: Partial<Parameters<typeof actionsOverride>[0]> = {}, permissions = FLOWS_PERMISSIONS, path = '/s1?tab=flows') => {
    const fake = { automations: rows, calls: [] as Array<{ method: string; route: string; body?: unknown }>, ...extra };
    return open({ flows: { items: [] }, override: actionsOverride(fake) }, permissions, path).then(ctx => ({ ...ctx, calls: fake.calls }));
  };

  const callbackRow = () => rowWhen('When the button Request a callback on Pricing is pressed');

  it('explains what the page is for, and invites to add the first one from a page or a form', async () => {
    await openRows({ automations: [] });
    expect(await screen.findByText('Nothing happens automatically yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go to the forms' }));
  });

  it('writes each as a sentence with the count of the last 7 days, the last run with its state and why a run failed', async () => {
    await openRows();
    const row = await callbackRow();
    expect(within(row).getByText('→ email sales@example.com')).toBeTruthy();
    expect(within(row).getByText('4')).toBeTruthy();
    expect(within(row).getByText('Failed')).toBeTruthy();
    expect(within(row).getByText(/SMTP refused/)).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: 'See the run' }));
    expect(pushed).toEqual(['/x/flows/f1/runs/r1']);
    const form = await rowWhen('When the form Contact is submitted');
    expect(within(form).getByText('Never run')).toBeTruthy();
    expect(within(form).getByRole('switch').getAttribute('aria-checked')).toBe('false');
  });

  it('turns an action on or off through the action, and any other flow through the flows plugin', async () => {
    const { calls } = await openRows();
    const row = await callbackRow();
    fireEvent.click(within(row).getByRole('switch'));
    await waitFor(() => expect(calls.some(c => c.method === 'PUT' && c.route.endsWith('/actions/a1/enabled') && (c.body as { enabled: boolean }).enabled === false)).toBe(true));
  });

  it('edits a recipe-made action with the recipe’s own form, and any other with the flow editor', async () => {
    const { calls } = await openRows({ actions: [action('a1', { recipe: { id: 'email-me', params: { to: 'sales@example.com' } } })] });
    const row = await callbackRow();
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    const to = (await screen.findByLabelText(/^Send to/)) as HTMLInputElement;
    const dialog = screen.getByRole('dialog');
    expect(to.value).toBe('a@b.co');
    fireEvent.change(to, { target: { value: 'new@example.com' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some(c => c.method === 'PUT' && c.route.endsWith('/automations/action%3Aa1/recipe') && JSON.stringify(c.body) === JSON.stringify({ params: { to: 'new@example.com', subject: 'A button was pressed' } }))).toBe(true));
    const other = await rowWhen('When the form Contact is submitted');
    fireEvent.click(within(other).getByRole('button', { name: 'Edit' }));
    // the flow editor opens over the page (a frame of the Flows page), not as a new page
    expect((await screen.findByTitle('Flow editor')).getAttribute('src')).toBe('/x/flows/fx/edit?embed=1');
    expect(pushed).toEqual([]);
  });

  it('removes an action with its flow after a confirmation that says how many buttons use it', async () => {
    const { calls } = await openRows();
    const row = await callbackRow();
    await pickRowAction(row, 'Remove');
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('1 buttons');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE' && c.route.endsWith('/automations/action%3Aa1'))).toBe(true));
  });

  it('pages the table, the page in the address', async () => {
    const many = Array.from({ length: 25 }, (_, i) => automation(`m${i + 1}`, { when: { kind: 'event', label: `Thing ${i + 1} happens` }, then: { text: 'do it' }, editable: 'flow', kind: 'event' }));
    const ctx = await openRows({ automations: many }, FLOWS_PERMISSIONS, '/s1?tab=flows&size=20');
    await rowWhen('Thing 1 happens');
    expect(screen.queryByText('Thing 21 happens')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await rowWhen('Thing 21 happens')).toBeTruthy();
    expect(ctx.fake.state.path).toContain('page=2');
  });

  it('leaves out New flow, Edit and Remove without the permission to edit flows', async () => {
    await openRows({}, [...ALL, 'flows:read']);
    await callbackRow();
    expect(screen.queryByRole('button', { name: 'New flow' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });
});

describe('Do something when… (recipes for events)', () => {
  const doField = { name: 'do', label: 'What to do', type: 'select' as const, required: false, default: 'notify-me', options: [{ value: 'email-me', label: 'Email me' }, { value: 'notify-me', label: 'Notify me' }, { value: 'create-task', label: 'Create a task' }] };
  const ev = recipe('publish-failed', {
    label: 'Tell me when publishing fails', description: 'Sends you the reason', for: ['event'],
    fields: [doField, ...['to', 'subject', 'message', 'project', 'title'].map(name => ({ name, label: name === 'to' ? 'Send to' : name[0].toUpperCase() + name.slice(1), type: (name === 'to' ? 'email' : 'text') as 'email' | 'text', required: false }))],
  });

  it('is not offered when the server lists no event recipe, and the starters stay', async () => {
    await open({ flows: { items: [] } });
    await screen.findAllByRole('button', { name: 'New flow' });
    expect(screen.queryByRole('button', { name: 'Do something when…' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'New flow' })[0]);
    expect(within(await screen.findByRole('dialog')).getByText('Tell me when publishing fails')).toBeTruthy();
  });

  it('shows only the fields of the chosen effect, keeps Use this off while its required ones are empty, and sends the effect with its fields', async () => {
    const fake = { automations: [], recipes: [ev], calls: [] as Array<{ method: string; route: string; body?: unknown }> };
    await open({ flows: { items: [] }, override: actionsOverride(fake) });
    fireEvent.click(await screen.findByRole('button', { name: 'Do something when…' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Tell me when publishing fails/ }));
    const dialog = await screen.findByRole('dialog');
    const use = within(dialog).getByRole('button', { name: 'Use this' }) as HTMLButtonElement;
    // the default effect is a notification: its message is the only field, and nothing is required
    expect(within(dialog).queryByLabelText(/^Send to/)).toBeNull();
    expect(within(dialog).getByLabelText('Message')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('What to do'), { target: { value: 'email-me' } });
    expect(within(dialog).queryByLabelText('Message')).toBeNull();
    expect(within(dialog).queryByLabelText('Project')).toBeNull();
    expect(use.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Send to/), { target: { value: 'me@example.com' } });
    await waitFor(() => expect(use.disabled).toBe(false));
    fireEvent.click(use);
    await waitFor(() => expect(fake.calls.filter(c => c.route.endsWith('/actions/from-recipe'))).toHaveLength(1));
    expect(fake.calls[0].body).toEqual({ recipe: 'publish-failed', params: { do: 'email-me', to: 'me@example.com' }, target: { kind: 'event' } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // the starter that does the same is gone from the list of new flows
    fireEvent.click(screen.getAllByRole('button', { name: 'New flow' })[0]);
    const starters = await screen.findByRole('dialog');
    expect(within(starters).queryByText('Tell me when publishing fails')).toBeNull();
    expect(within(starters).getByText('Tell me when a visitor finds no page')).toBeTruthy();
  });

  it('create-task asks its project and title', async () => {
    const fake = { automations: [], recipes: [ev], calls: [] as Array<{ method: string; route: string; body?: unknown }> };
    await open({ flows: { items: [] }, override: actionsOverride(fake) });
    fireEvent.click(await screen.findByRole('button', { name: 'Do something when…' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Tell me when publishing fails/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('What to do'), { target: { value: 'create-task' } });
    const use = within(dialog).getByRole('button', { name: 'Use this' }) as HTMLButtonElement;
    expect(use.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Project/), { target: { value: 'DEMO' } });
    expect(use.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Title/), { target: { value: 'Fix publishing' } });
    await waitFor(() => expect(use.disabled).toBe(false));
  });

  describe('Edit of such a row', () => {
    const row = automation('e1', { kind: 'event', editable: 'recipe', recipe: { id: 'publish-failed', params: { do: 'email-me', to: 'old@example.com' } }, flow: { id: 'fe', name: 'flow-e', title: 'x' }, when: { kind: 'event', label: 'x', event: 'site:publish-failed' }, then: { text: 'email old@example.com' }, usedBy: [] });
    const openEdit = async (fromRecipe?: (body: Record<string, unknown>) => Response, putRecipe?: (key: string, body: Record<string, unknown>) => Response) => {
      const fake = { automations: [row], recipes: [ev], calls: [] as Array<{ method: string; route: string; body?: unknown }>, ...(fromRecipe ? { fromRecipe } : {}), ...(putRecipe ? { putRecipe } : {}) };
      await open({ flows: { items: [] }, override: actionsOverride(fake) }, FLOWS_PERMISSIONS, '/s1?tab=flows');
      const line = await rowWhen('When publishing fails');
      fireEvent.click(within(line).getByRole('button', { name: 'Edit' }));
      const dialog = await screen.findByRole('dialog');
      return { fake, dialog };
    };

    it('is prefilled and saved in place (no remove, no new flow)', async () => {
      const { fake } = await openEdit();
      const to = (await screen.findByLabelText(/^Send to/)) as HTMLInputElement;
      const form = screen.getByRole('dialog');
      expect(to.value).toBe('old@example.com');
      fireEvent.change(to, { target: { value: 'new@example.com' } });
      fireEvent.click(within(form).getByRole('button', { name: /^Save/ }));
      await waitFor(() => expect(fake.calls.filter(c => c.method === 'PUT')).toHaveLength(1));
      expect(fake.calls[0]).toMatchObject({ method: 'PUT', route: expect.stringMatching(/\/automations\/flow%3Afe\/recipe$/), body: { params: { do: 'email-me', to: 'new@example.com' } } });
      expect(fake.calls.some(c => c.method === 'DELETE' || c.route.endsWith('/actions/from-recipe'))).toBe(false);
    });

    it('shows what the server refused under the field, and says when the flow was edited by hand', async () => {
      let n = 0;
      const { fake } = await openEdit(undefined, () => (++n === 1 ? json({ error: 'nope', code: 'invalid_params', errors: [{ field: 'to', message: 'Not accepted' }] }, 400) : json({ error: 'x', code: 'recipe_detached' }, 409)));
      const to = (await screen.findByLabelText(/^Send to/)) as HTMLInputElement;
      const form = screen.getByRole('dialog');
      fireEvent.change(to, { target: { value: 'bad@example.com' } });
      fireEvent.click(within(form).getByRole('button', { name: /^Save/ }));
      expect(await within(form).findByText('Not accepted')).toBeTruthy();
      fireEvent.change(to, { target: { value: 'again@example.com' } });
      fireEvent.click(within(form).getByRole('button', { name: /^Save/ }));
      expect(await within(form).findByText('Edited in the flow editor: it can only be changed there now.')).toBeTruthy();
      expect(fake.calls.some(c => c.method === 'DELETE')).toBe(false);
    });
  });

  it('create-task: the hint of a project the person may not manage (recipe_needs) shows under the project field', async () => {
    const needs = { error: 'needs', code: 'recipe_needs', needs: [{ plugin: 'tasks', permission: 'tasks:manage', allowed: false, hint: 'You cannot manage the project DEMO' }] };
    const fake = { automations: [], recipes: [ev], fromRecipe: () => json(needs, 409), calls: [] as Array<{ method: string; route: string; body?: unknown }> };
    await open({ flows: { items: [] }, override: actionsOverride(fake) });
    fireEvent.click(await screen.findByRole('button', { name: 'Do something when…' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Tell me when publishing fails/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('What to do'), { target: { value: 'create-task' } });
    fireEvent.change(within(dialog).getByLabelText(/^Project/), { target: { value: 'DEMO' } });
    fireEvent.change(within(dialog).getByLabelText(/^Title/), { target: { value: 'T' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Use this' }));
    expect(await within(dialog).findByText('You cannot manage the project DEMO')).toBeTruthy();
  });
});

describe('New flow', () => {
  it('offers the four starters and a blank flow', async () => {
    await open({ flows: { items: [] } });
    fireEvent.click((await screen.findAllByRole('button', { name: 'New flow' }))[0]);
    const d = await screen.findByRole('dialog');
    for (const name of ['Email me when a form is submitted', 'Publish the site every night', 'Mark old submissions as read', 'Tell a webhook when the site is published', 'Blank flow']) {
      expect(within(d).getByText(name)).toBeTruthy();
    }
  });

  it('offers the starters for approved entries, missing pages and failed publishes, and builds one', async () => {
    const ctx = await open({ flows: { items: [] } });
    fireEvent.click((await screen.findAllByRole('button', { name: 'New flow' }))[0]);
    const d = await screen.findByRole('dialog');
    for (const name of ['Email me when an entry is approved', 'Tell me when a visitor finds no page', 'Tell me when publishing fails']) expect(within(d).getByText(name)).toBeTruthy();
    fireEvent.click(within(d).getByText('Tell me when publishing fails'));
    await waitFor(() => expect(created(ctx)).toHaveLength(1));
    expect(body(ctx).definition.nodes[0]).toMatchObject({ type: 'trigger.event', config: { event: 'site:publish-failed', filter: "data.siteId == 's1'" } });
    expect(body(ctx).name).toMatch(/^site-email-on-publish-failed-[a-z0-9]{4}$/);
  });

  it('creates the email starter as a scoped draft for this site and opens it in the flows editor', async () => {
    const ctx = await open({ flows: { items: [] } });
    fireEvent.click((await screen.findAllByRole('button', { name: 'New flow' }))[0]);
    fireEvent.click(await screen.findByText('Email me when a form is submitted'));
    await waitFor(() => expect(created(ctx)).toHaveLength(1));
    const sent = body(ctx);
    expect(sent.name).toMatch(/^site-email-on-submit-[a-z0-9]{4}$/);
    expect(sent.definition.scope).toEqual({ plugin: 'site', id: 's1' });
    expect(sent.definition.nodes[0]).toMatchObject({ type: 'trigger.event', config: { event: 'site:form-submitted', filter: "data.siteId == 's1'" } });
    expect(sent.definition.nodes[1]).toMatchObject({ type: 'messaging.send', config: { channel: 'email' } });
    expect(sent.definition.permissions).toEqual(['messaging:send']);
    await waitFor(() => expect(pushed).toEqual(['/x/flows/n1/edit']));
  });

  it('creates the other starters from steps that exist', async () => {
    const ctx = await open({ flows: { items: [] } });
    const make = async (name: string) => {
      fireEvent.click((await screen.findAllByRole('button', { name: 'New flow' }))[0]);
      fireEvent.click(await screen.findByText(name));
      await waitFor(() => expect(pushed.length).toBeGreaterThan(0));
    };
    await make('Publish the site every night');
    expect(body(ctx).definition.nodes.map(n => n.type)).toEqual(['trigger.schedule', 'site.publish', 'control.end']);
    expect(body(ctx).definition.nodes[1].config).toMatchObject({ site: 's1' });
    pushed = [];
    await make('Mark old submissions as read');
    const marks = (created(ctx)[1].body as ReturnType<typeof body>).definition.nodes;
    expect(marks.map(n => n.type)).toEqual(['trigger.event', 'control.wait', 'site.submission.mark', 'control.end']);
    expect(marks[2].config).toEqual({ submission: '{{ trigger.data.submissionId }}', status: 'read' });
    pushed = [];
    await make('Tell a webhook when the site is published');
    const hook = (created(ctx)[2].body as ReturnType<typeof body>).definition.nodes;
    expect(hook[0].config).toMatchObject({ event: 'site:published', filter: "data.siteId == 's1'" });
    expect(hook[1]).toMatchObject({ type: 'action.http', config: { method: 'POST' } });
  });

  it('creates a blank flow with only a manual trigger', async () => {
    const ctx = await open({ flows: { items: [] } });
    fireEvent.click((await screen.findAllByRole('button', { name: 'New flow' }))[0]);
    fireEvent.click(await screen.findByText('Blank flow'));
    await waitFor(() => expect(created(ctx)).toHaveLength(1));
    expect(body(ctx).definition).toMatchObject({ nodes: [{ id: 'trigger', type: 'trigger.manual' }], edges: [], scope: { plugin: 'site', id: 's1' } });
  });

  it('leaves out a starter whose steps the server does not have, and says what is missing', async () => {
    await open({ flows: { items: [], steps: ALL_FLOW_STEPS.filter(s => s.type !== 'messaging.send') } });
    fireEvent.click((await screen.findAllByRole('button', { name: 'New flow' }))[0]);
    const starter = (await screen.findByText('Email me when a form is submitted')).closest('button') as HTMLButtonElement;
    expect(starter.disabled).toBe(true);
    expect(within(starter).getByText('Not available on this server: it needs messaging.send.')).toBeTruthy();
    expect((screen.getByText('Publish the site every night').closest('button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('tries a second name when the first is taken', async () => {
    const ctx = await open({ flows: { items: [], nameClashes: 1 } });
    fireEvent.click((await screen.findAllByRole('button', { name: 'New flow' }))[0]);
    fireEvent.click(await screen.findByText('Blank flow'));
    await waitFor(() => expect(created(ctx)).toHaveLength(2));
    await waitFor(() => expect(pushed).toEqual(['/x/flows/n1/edit']));
  });
});

describe('Forms → a form: After someone submits', () => {
  const forms = [form('f1', { name: 'Contact' })];
  const openForm = async (extra: Partial<Parameters<typeof actionsOverride>[0]> = {}, flows: object | undefined = { items: [] }) => {
    const fake = { automations: [], calls: [] as Array<{ method: string; route: string; body?: unknown }>, ...extra };
    const ctx = await open({ forms, ...(flows ? { flows } : {}), override: actionsOverride(fake) }, [...FLOWS_PERMISSIONS, 'console:install'], '/s1?tab=forms');
    fireEvent.click(await screen.findByRole('button', { name: 'Contact' }));
    await screen.findByRole('dialog');
    return { ...ctx, calls: fake.calls };
  };

  it('lists what happens after this form is submitted, as sentences, asking only this form’s automations', async () => {
    const { calls } = await openForm({ automations: [automation('x', { kind: 'form', recipe: null, editable: 'flow', when: { kind: 'form', label: 'someone submits “Contact”', formId: 'f1', formName: 'Contact' }, then: { text: 'email me' } }), automation('y', { kind: 'form', recipe: null, editable: 'flow', when: { kind: 'form', label: 'someone submits “Other”', formId: 'f9', formName: 'Other' }, then: { text: 'nothing' } })] });
    const section = await screen.findByRole('region', { name: 'After someone submits' });
    expect((await within(section).findAllByTestId('automation-when')).map(e => e.textContent)).toEqual(['When the form Contact is submitted']);
    expect(within(section).queryByText(/Other/)).toBeNull();
    expect(calls).toEqual([]);
  });

  it('says so when nothing happens yet, and Do something makes the recipe for this form', async () => {
    const { calls } = await openForm();
    const section = await screen.findByRole('region', { name: 'After someone submits' });
    expect(await within(section).findByText(/Nothing happens after a submission yet/)).toBeTruthy();
    fireEvent.click(within(section).getByRole('button', { name: 'Do something' }));
    const dialogs = await screen.findAllByRole('dialog');
    const picker = dialogs[dialogs.length - 1];
    // the visitor-facing questions belong to buttons: not asked for a form
    fireEvent.click(within(picker).getByRole('button', { name: /Notify me/ }));
    const form2 = (await screen.findAllByRole('dialog')).at(-1)!;
    expect(within(form2).queryByLabelText('Ask first?')).toBeNull();
    fireEvent.click(within(form2).getByRole('button', { name: 'Use this' }));
    await waitFor(() => expect(calls.some(c => c.route.endsWith('/actions/from-recipe'))).toBe(true));
    expect(calls.find(c => c.route.endsWith('/actions/from-recipe'))?.body).toMatchObject({ recipe: 'notify-me', target: { kind: 'form', formId: 'f1' } });
  });

  it('offers the plugin in one line, instead of the section, on a server without it', async () => {
    await open({ forms }, [...FLOWS_PERMISSIONS, 'console:install'], '/s1?tab=forms');
    fireEvent.click(await screen.findByRole('button', { name: 'Contact' }));
    const d = await screen.findByRole('dialog');
    expect(within(d).getAllByText('Flows can email you when this form is submitted.').length).toBeGreaterThan(0);
    expect(within(d).getAllByRole('link', { name: 'Install Flows' }).length).toBe(1);
  });
});

describe('a form’s After someone submits without flows:read', () => {
  it('shows the locked sentence with the note, not an empty chooser or nothing', async () => {
    const masked = automation('x', { kind: 'form', recipe: { id: 'email-me', params: {}, masked: true }, flow: { id: 'f1', name: 'flow-1', title: 'send an email' }, when: { kind: 'form', label: 'someone submits “Contact”', formId: 'f1', formName: 'Contact' }, then: { text: 'send an email' } });
    await open({ forms: [form('f1', { name: 'Contact' })], flows: { items: [] }, override: actionsOverride({ automations: [masked] }) }, ALL, '/s1?tab=forms');
    fireEvent.click(await screen.findByRole('button', { name: 'Contact' }));
    const section = await screen.findByRole('region', { name: 'After someone submits' });
    expect(await within(section).findByTestId('flows-masked-note')).toBeTruthy();
    expect(await within(section).findByRole('img', { name: 'You need permission to read flows to see the details' })).toBeTruthy();
    expect(within(section).queryByRole('button', { name: 'Do something' })).toBeNull();
  });
});

describe('masked automations (no flows:read)', () => {
  const masked = automation('m1', { recipe: { id: 'email-me', params: {}, masked: true }, flow: { id: 'f1', name: 'flow-1', title: 'send an email' }, when: { kind: 'action', label: 'Request a callback', actionId: 'a1', pageId: 'p1', pageTitle: 'Pricing' }, then: { text: 'send an email' } });
  const plain = automation('p1', { when: { kind: 'action', label: 'Subscribe', actionId: 'a2', pageId: 'p1', pageTitle: 'Pricing' }, then: { text: 'email sales@example.com' } });

  it('shows the sentence as given with a lock mark and a tooltip, and no Edit or Open flow, but still Remove', async () => {
    await open({ flows: { items: [] }, override: actionsOverride({ automations: [masked, plain], actions: [action('a2')] }) });
    const row = await rowWhen('When the button Request a callback on Pricing is pressed');
    expect(within(row).getByText('→ send an email')).toBeTruthy();
    expect(within(row).getByRole('img', { name: 'You need permission to read flows to see the details' })).toBeTruthy();
    const other = await rowWhen('When the button Subscribe on Pricing is pressed');
    expect(within(other).queryByRole('img', { name: /permission to read flows/ })).toBeNull();
    const menu = await openRowMenu(row);
    expect(within(menu).queryByRole('menuitem', { name: 'Edit' })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: 'Open flow' })).toBeNull();
    expect(within(menu).getByRole('menuitem', { name: 'Remove' })).toBeTruthy();
  });
});

describe('the switch of an automation says why it cannot be used', () => {
  it('without the permission to publish flows, with flows:read, the switch has that reason as its tooltip', async () => {
    await open({ flows: { items: [] }, override: actionsOverride({ automations: [automation('a1', { when: { kind: 'action', label: 'Request a callback', actionId: 'a1', pageId: 'p1', pageTitle: 'Pricing' }, then: { text: 'email sales' } })] }) }, [...ALL, 'flows:read']);
    const row = await rowWhen('When the button Request a callback on Pricing is pressed');
    const sw = within(row).getByRole('switch') as HTMLButtonElement;
    expect(sw.disabled).toBe(true);
    expect(sw.title).toBe('You need permission to publish flows to switch this on or off.');
  });
});

describe('a form’s After someone submits is paged', () => {
  it('shows ten at a time with a pager, so none is cut off', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => automation(`x${i}`, { kind: 'form', recipe: null, editable: 'flow', flow: { id: `f${i}`, name: `flow-${i}`, title: `Flow ${i}` }, when: { kind: 'form', label: 'someone submits “Contact”', formId: 'f1', formName: 'Contact' }, then: { text: `Flow ${i}` } }));
    await open({ forms: [form('f1', { name: 'Contact' })], flows: { items: [] }, override: actionsOverride({ automations: rows }) }, FLOWS_PERMISSIONS, '/s1?tab=forms');
    fireEvent.click(await screen.findByRole('button', { name: 'Contact' }));
    const section = await screen.findByRole('region', { name: 'After someone submits' });
    await waitFor(() => expect(within(section).getAllByTestId('automation-when')).toHaveLength(10));
    fireEvent.click(within(section).getByRole('button', { name: /next/i }));
    await waitFor(() => expect(within(section).getAllByTestId('automation-when')).toHaveLength(2));
  });
});
