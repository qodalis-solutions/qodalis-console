// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { pickRowAction, rowOf } from './test/rowMenu';
import { ALL, renderSite, unmountSite } from './test/mount';
import { ALL_FLOW_STEPS, flow, form } from './test/server';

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
const open = (options = {}, permissions: string[] = FLOWS_PERMISSIONS, path = '/s1?tab=flows') => renderSite(path, options, permissions);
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

  it('says so when the plugin is installed but the viewer has no access to flows', async () => {
    await open({ flows: { items: [], forbidden: true } }, [...ALL, 'console:install']);
    expect(await screen.findByText('You do not have access to Flows.')).toBeTruthy();
    expect(screen.queryByText(OFFER_TITLE)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Install Flows' })).toBeNull();
  });

  it('says so when the server answers but the viewer lacks flows:read', async () => {
    await open({ flows: { items: [] } }, ALL);
    expect(await screen.findByText('You do not have access to Flows.')).toBeTruthy();
  });

  it('shows the list, not the offer, when the plugin is there', async () => {
    await open({ flows: { items: [] } });
    expect(await screen.findByText('No flows for this site yet')).toBeTruthy();
    expect(screen.queryByText(OFFER_TITLE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Flows' })).toBeTruthy();
  });
});

describe('the flows of the site', () => {
  it('explains what site flows are when there are none', async () => {
    await open({ flows: { items: [flow('x', { scope: { plugin: 'site', id: 'other' } })] } });
    expect(await screen.findByText('No flows for this site yet')).toBeTruthy();
    expect(screen.getByText(/Flows do things for you when something happens on your site/)).toBeTruthy();
  });

  it('lists only the flows of this site, with the trigger in words, the state of the last run and Open', async () => {
    await open({
      flows: {
        items: [
          flow('a', { title: 'Mail me', trigger: { type: 'event', event: 'site:form-submitted' }, enabled: true, publishedVersion: 2, lastRun: { id: 'r1', status: 'failed', startedAt: '2026-12-30T09:00:00Z' } }),
          flow('b', { title: 'Nightly', trigger: { type: 'schedule', cron: '0 2 * * *' } }),
          flow('c', { title: 'Not mine', scope: { plugin: 'site', id: 'other' } }),
        ],
      },
    });
    const mine = (await screen.findByText('Mail me')).closest('tr') as HTMLElement;
    expect(screen.queryByText('Not mine')).toBeNull();
    expect(within(mine).getAllByText('Someone submits a form').length).toBeGreaterThan(0);
    expect(within(mine).getByText('Failed')).toBeTruthy();
    expect((within(mine).getByRole('switch') as HTMLButtonElement).getAttribute('aria-checked')).toBe('true');
    const nightly = rowOf('Nightly');
    expect(within(nightly).getAllByText('On a schedule: 0 2 * * *').length).toBeGreaterThan(0);
    expect(within(nightly).getByText('Never run')).toBeTruthy();
    fireEvent.click(within(mine).getByRole('button', { name: 'Open' }));
    expect(pushed).toEqual(['/x/flows/a/edit']);
  });

  it('pages the list, the page in the address', async () => {
    const items = Array.from({ length: 25 }, (_, i) => flow(`f${i + 1}`, { title: `Flow number ${i + 1}` }));
    const ctx = await open({ flows: { items } }, FLOWS_PERMISSIONS, '/s1?tab=flows&size=20');
    await screen.findByText('Flow number 1');
    expect(screen.queryByText('Flow number 21')).toBeNull();
    expect(ctx.site.calls.some(c => c.path.includes('scope=site%3As1') && c.path.includes('size=20'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(await screen.findByText('Flow number 21')).toBeTruthy();
    expect(ctx.fake.state.path).toContain('page=2');
  });

  it('turns a published flow on and off; a draft cannot be turned on', async () => {
    const ctx = await open({ flows: { items: [flow('a', { title: 'Published', publishedVersion: 1 }), flow('b', { title: 'Draft' })] } });
    const published = (await screen.findByText('Published')).closest('tr') as HTMLElement;
    const draft = rowOf('Draft');
    expect((within(draft).getByRole('switch') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(published).getByRole('switch'));
    await waitFor(() => expect(ctx.site.calls.some(c => c.method === 'POST' && c.path === '/api/v1/qd/flows/a/enable')).toBe(true));
    await waitFor(() => expect(within(rowOf('Published')).getByRole('switch').getAttribute('aria-checked')).toBe('true'));
  });

  it('opens the runs of a flow from the row menu', async () => {
    await open({ flows: { items: [flow('a', { title: 'Mail me' })] } });
    await screen.findByText('Mail me');
    await pickRowAction(rowOf('Mail me'), 'View runs');
    expect(pushed).toEqual(['/x/flows/a']);
  });

  it('leaves out New flow without the permission to edit flows', async () => {
    await open({ flows: { items: [] } }, [...ALL, 'flows:read']);
    await screen.findByText('No flows for this site yet');
    expect(screen.queryByRole('button', { name: 'New flow' })).toBeNull();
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

describe('Forms → a form: When someone submits this form', () => {
  const forms = [form('f1', { name: 'Contact' })];
  const openForm = async (options: object) => {
    const ctx = await open({ forms, ...options }, FLOWS_PERMISSIONS, '/s1?tab=forms');
    fireEvent.click(await screen.findByRole('button', { name: 'Contact' }));
    await screen.findByRole('dialog');
    return ctx;
  };

  it('lists the flows that react to this form and not those of other forms', async () => {
    await openForm({
      flows: {
        items: [
          flow('a', { title: 'All forms', trigger: { type: 'event', event: 'site:form-submitted', filter: "data.siteId == 's1'" } }),
          flow('b', { title: 'This form', trigger: { type: 'event', event: 'site:form-submitted', filter: "data.siteId == 's1' && data.formId == 'f1'" } }),
          flow('c', { title: 'Other form', trigger: { type: 'event', event: 'site:form-submitted', filter: "data.siteId == 's1' && data.formId == 'f9'" } }),
          flow('d', { title: 'Publishing', trigger: { type: 'event', event: 'site:published' } }),
        ],
      },
    });
    const section = await screen.findByRole('region', { name: 'When someone submits this form' });
    expect(await within(section).findByText('All forms')).toBeTruthy();
    expect(within(section).getByText('This form')).toBeTruthy();
    expect(within(section).queryByText('Other form')).toBeNull();
    expect(within(section).queryByText('Publishing')).toBeNull();
  });

  it('says so when no flow reacts, and Add a flow makes the email starter for this form', async () => {
    const ctx = await openForm({ flows: { items: [] } });
    const section = await screen.findByRole('region', { name: 'When someone submits this form' });
    expect(await within(section).findByText('No flow reacts to this form yet.')).toBeTruthy();
    fireEvent.click(within(section).getByRole('button', { name: 'Add a flow' }));
    const dialogs = await screen.findAllByRole('dialog');
    const picker = dialogs[dialogs.length - 1];
    expect(within(picker).queryByText('Blank flow')).toBeNull();
    expect(within(picker).queryByText('Publish the site every night')).toBeNull();
    fireEvent.click(within(picker).getByText('Email me when a form is submitted'));
    await waitFor(() => expect(created(ctx)).toHaveLength(1));
    expect(body(ctx).definition.nodes[0].config.filter).toBe("data.siteId == 's1' && data.formId == 'f1'");
    expect(body(ctx).title).toContain('Contact');
    await waitFor(() => expect(pushed).toEqual(['/x/flows/n1/edit']));
  });

  it('offers the plugin in one line, instead of the section, on a server without it', async () => {
    await open({ forms }, [...FLOWS_PERMISSIONS, 'console:install'], '/s1?tab=forms');
    fireEvent.click(await screen.findByRole('button', { name: 'Contact' }));
    const d = await screen.findByRole('dialog');
    expect(screen.queryByRole('region', { name: 'When someone submits this form' })).toBeNull();
    expect(within(d).getByText('Flows can email you when this form is submitted.')).toBeTruthy();
    expect(within(d).getByRole('link', { name: 'Install Flows' })).toBeTruthy();
  });
});
