// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import EventsPage from '../EventsPage';
import { I18nProvider } from '../../../i18n';
import { WebSocketProvider } from '../../../context/WebSocketContext';
import { setToken } from '../../../api/client';
import { FakeWebSocket, json } from '../../../test/fakes';
import type { EventCatalogItem, EventSubscriber } from '../../../api/events';
import { CATALOG, SUBSCRIBERS } from './fixtures';

let granted: string[] = ['*'];
vi.mock('../../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../../context/ExtensionsContext')>();
  return { ...original, useExtensions: () => ({ extensions: [], loading: false, user: { id: '1', name: 'a' }, permissions: [], hasPermission: (p: string) => granted.includes('*') || granted.includes(p), reload: () => {} }) };
});

interface Options {
  subscribers?: 'missing' | 'ok';
  catalog?: EventCatalogItem[];
  catalogTotal?: number;
  list?: EventSubscriber[];
  listTotal?: number;
  incomplete?: boolean;
  instances?: number;
  /** The big request for the map answers with this status (the probe of size 1 does not). */
  failMap?: number;
}
let calls: string[] = [];
let options: Options = {};

function serve(o: Options = {}) {
  options = o;
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const path = url.split('?')[0];
    const q = new URLSearchParams(url.split('?')[1] ?? '');
    calls.push(url);
    const page = Number(q.get('page') ?? 1);
    const size = Number(q.get('size') ?? 20);
    if (path === '/api/v1/qcli/capabilities') return json({ os: 'linux', shell: false, platform: 'node', version: '1', features: [], sockets: { events: [1, 2] } });
    if (path === '/api/v1/qcli/events/catalog') {
      const items = options.catalog ?? CATALOG;
      return json({ items: items.slice((page - 1) * size, page * size), total: options.catalogTotal ?? items.length });
    }
    if (path === '/api/v1/qcli/events/subscribers') {
      if (options.subscribers === 'missing') return json({ error: 'not found' }, 404);
      if (options.failMap && size > 1) return json({ error: options.failMap === 403 ? 'forbidden: missing permission events:admin' : 'nope' }, options.failMap);
      const all = options.list ?? SUBSCRIBERS;
      const type = q.get('type');
      const items = type ? all.filter(s => s.pattern === '*' || s.pattern === type || (s.pattern.endsWith('*') && type.startsWith(s.pattern.slice(0, -1)))) : all;
      return json({ items: items.slice(0, size), total: options.listTotal ?? items.length, ...(options.incomplete ? { incomplete: true } : {}) });
    }
    if (path === '/api/v1/qcli/events/history') return json({ items: [], total: 0 });
    if (path === '/api/v1/qcli/events/transport') return json({ name: 'database', durable: true, instanceId: 'i1', instances: options.instances ?? 1, groups: [{ group: 'flows.triggers', pattern: 'store:*', source: 'flows', pending: 0, inFlight: 0, dead: 0 }] });
    if (path === '/api/v1/qcli/events/connections') return json({ items: [], total: 0 });
    return json({ error: 'not found' }, 404);
  }));
}

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}
const where = () => screen.getByTestId('where').textContent;

beforeEach(() => {
  granted = ['*'];
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
  FakeWebSocket.install();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
});

async function mount(path: string) {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <WebSocketProvider><EventsPage /><Where /></WebSocketProvider>
      </MemoryRouter>
    </I18nProvider>,
  );
  await act(async () => {});
}
const widthOf = (width: number) => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
const nodes = () => [...document.querySelectorAll<HTMLElement>('[data-node]')].map(n => n.dataset.node);
const edges = () => [...document.querySelectorAll<SVGPathElement>('[data-edge]')].map(e => e.dataset.edge);
const node = (id: string) => document.querySelector<HTMLElement>(`[data-node="${id}"]`)!;
const edge = (id: string) => document.querySelector<SVGPathElement>(`[data-edge="${id}"]`)!;
const pick = async (label: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: new RegExp(label) }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
};

describe('Map tab', () => {
  it('is shown with events:admin on a server that has the subscribers route, and hidden otherwise', async () => {
    serve();
    await mount('/events');
    expect(await screen.findByRole('tab', { name: 'Map' })).toBeTruthy();
    cleanup();
    serve({ subscribers: 'missing' });
    await mount('/events?tab=map');
    await waitFor(() => expect(calls.some(c => c.includes('/events/subscribers'))).toBe(true));
    await act(async () => {});
    expect(screen.queryByRole('tab', { name: 'Map' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe('true');
    cleanup();
    granted = ['events:read'];
    serve();
    await mount('/events');
    await act(async () => {});
    expect(screen.queryByRole('tab', { name: 'Map' })).toBeNull();
    expect(calls.some(c => c.includes('/events/subscribers'))).toBe(false);
  });

  it('draws publishers, types and subscribers as buttons, with a line for each link', async () => {
    serve();
    await mount('/events?tab=map');
    await waitFor(() => expect(nodes().length).toBeGreaterThan(0));
    expect(nodes().filter(n => n!.startsWith('p:'))).toEqual(['p:cache', 'p:core', 'p:jobs', 'p:payroll', 'p:store', 'p:users']);
    expect(nodes().filter(n => n!.startsWith('t:'))).toHaveLength(8);
    expect(nodes().filter(n => n!.startsWith('s:'))).toHaveLength(9);
    expect(nodes()).toContain('every');
    for (const n of document.querySelectorAll('[data-node]')) expect(n.tagName).toBe('BUTTON');
    // 7 publisher lines, 2 + 2 + 1 + 1 + 1... see the model's tests for the rest
    expect(edges()).toContain('p:jobs>t:job:completed');
    expect(edges()).toContain('t:store:order.created>s:0');
    expect(edges()).toContain('t:job:started>s:2');
    expect(edges()).toContain('t:user:created>s:3');
    expect(edges()).toContain('t:user:deleted>s:3');
    // the lines are decorative
    expect(screen.getByTestId('map-lines').getAttribute('aria-hidden')).toBe('true');
    // all in the document order of reading: publishers, then types, then subscribers
    expect(nodes().indexOf('p:users')).toBeLessThan(nodes().indexOf('t:cache:invalidated'));
    expect(nodes().indexOf('every')).toBeLessThan(nodes().indexOf('s:0'));
  });

  it('draws a `*` subscriber once, joined to "Every event" and to no type', async () => {
    serve();
    await mount('/events?tab=map');
    await waitFor(() => expect(node('every')).toBeTruthy());
    expect(edges()).toContain('every>s:4');
    expect(edges()).toContain('every>s:5');
    expect(edges().filter(e => /^t:.*>s:[45]$/.test(e!))).toEqual([]);
    expect(node('every').getAttribute('aria-label')).toContain('Every event');
    // a pattern subscriber is joined to each type it matches
    expect(edges().filter(e => e!.endsWith('>s:2'))).toEqual(['t:job:completed>s:2', 't:job:started>s:2']);
  });

  it('shows the types nobody reacts to and the subscribers that match no type as muted', async () => {
    serve();
    await mount('/events?tab=map');
    await waitFor(() => expect(node('t:payroll:run')).toBeTruthy());
    expect(node('t:payroll:run').textContent).toContain('Nobody reacts');
    expect(node('t:payroll:run').className).toContain('border-dashed');
    expect(node('t:job:completed').textContent).toContain('Reacting: 2');
    expect(node('s:8').textContent).toContain('Matches no declared type');
    expect(node('s:8').className).toContain('border-dashed');
    expect(edges().some(e => e!.endsWith('>s:8'))).toBe(false);
  });

  it('labels subscribers by kind: flow, waiting runs with their count, job, code with its group, sockets with their count', async () => {
    serve();
    await mount('/events?tab=map');
    await waitFor(() => expect(node('s:0')).toBeTruthy());
    expect(node('s:0').textContent).toContain('Flow');
    expect(node('s:0').textContent).toContain('Notify on order');
    expect(node('s:1').textContent).toContain('Waiting runs: 2');
    expect(node('s:2').textContent).toContain('Job');
    expect(node('s:3').textContent).toContain('Code · audit.users');
    expect(node('s:5').textContent).toContain('Sockets: 3');
    // long labels are cut by the layout, the whole text stays in the title and the label
    expect(node('s:0').getAttribute('title')).toContain('Notify on order');
  });

  describe('filters, which live in the URL', () => {
    it('search', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      const box = screen.getByRole('searchbox', { name: 'Search the map…' });
      fireEvent.change(box, { target: { value: 'nightly' } });
      fireEvent.keyDown(box, { key: 'Enter' });
      await waitFor(() => expect(where()).toContain('mq=nightly'));
      expect(nodes().filter(n => n!.startsWith('t:'))).toEqual(['t:job:completed', 't:job:started']);
      expect(nodes().filter(n => n!.startsWith('s:'))).toEqual(['s:2']);
    });

    it('publisher', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      await pick('Publisher', 'users');
      await waitFor(() => expect(where()).toContain('msource=users'));
      expect(nodes().filter(n => n!.startsWith('p:'))).toEqual(['p:users']);
      expect(nodes().filter(n => n!.startsWith('t:'))).toEqual(['t:user:created', 't:user:deleted']);
    });

    it('subscriber kind', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      await pick('Subscriber kind', 'Job');
      await waitFor(() => expect(where()).toContain('mkind=job'));
      expect(nodes().filter(n => n!.startsWith('s:'))).toEqual(['s:2']);
      expect(nodes()).not.toContain('every');
    });

    it('only types somebody reacts to', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      const box = screen.getByRole('checkbox', { name: 'Only types somebody reacts to' }) as HTMLInputElement;
      expect(box.checked).toBe(false);
      fireEvent.click(box);
      await waitFor(() => expect(where()).toContain('mlive=1'));
      expect(nodes()).not.toContain('t:payroll:run');
      expect(nodes().filter(n => n!.startsWith('t:'))).toHaveLength(7);
    });

    it('is on by default above 40 types, and the person can turn it off', async () => {
      const many: EventCatalogItem[] = [...CATALOG, ...Array.from({ length: 40 }, (_, i) => ({ type: `bulk:t${i}`, source: 'bulk' }))];
      serve({ catalog: many });
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      expect((screen.getByRole('checkbox', { name: 'Only types somebody reacts to' }) as HTMLInputElement).checked).toBe(true);
      expect(nodes().filter(n => n!.startsWith('t:bulk'))).toEqual([]);
      fireEvent.click(screen.getByRole('checkbox', { name: 'Only types somebody reacts to' }));
      await waitFor(() => expect(where()).toContain('mlive=0'));
      expect(nodes().filter(n => n!.startsWith('t:bulk'))).toHaveLength(40);
    });

    it('starts from what the URL holds', async () => {
      serve();
      await mount('/events?tab=map&msource=jobs&mkind=flow-wait&mlive=1&mq=job');
      await waitFor(() => expect(node('t:job:completed')).toBeTruthy());
      expect(nodes().filter(n => n!.startsWith('t:'))).toEqual(['t:job:completed']);
      expect(nodes().filter(n => n!.startsWith('s:'))).toEqual(['s:1']);
    });

    it('says so when nothing matches', async () => {
      serve();
      await mount('/events?tab=map&mq=zzzz');
      expect(await screen.findByText('Nothing matches the filters.')).toBeTruthy();
    });
  });

  describe('system subscribers', () => {
    it('are shown with a System badge, title first, and hidden by msystem=0', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('s:core:types')).toBeTruthy());
      expect(node('s:core:types').textContent).toContain('System');
      expect(node('s:core:types').textContent).toContain('Reloads custom event types');
      expect(node('s:core:types').textContent).toContain('events:types-changed · core');
      expect(node('s:3').textContent).not.toContain('System');
      fireEvent.click(screen.getByRole('checkbox', { name: 'Show system subscribers and types' }));
      await waitFor(() => expect(where()).toContain('msystem=0'));
      expect(nodes()).not.toContain('s:core:types');
      expect(nodes()).not.toContain('t:events:types-changed');
    });
    it('is read from the URL', async () => {
      serve();
      await mount('/events?tab=map&msystem=0');
      await waitFor(() => expect(node('every')).toBeTruthy());
      expect(nodes()).not.toContain('s:core:types');
      expect((screen.getByRole('checkbox', { name: 'Show system subscribers and types' }) as HTMLInputElement).checked).toBe(false);
    });
  });

  describe('highlighting', () => {
    it('focusing a node lights its lines and the nodes at their other end and dims the rest', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      expect(document.querySelector('[data-active]')).toBeNull();
      fireEvent.focus(node('t:job:completed'));
      const lit = [...document.querySelectorAll('[data-active]')].map(e => (e as HTMLElement).dataset.edge).sort();
      expect(lit).toEqual(['p:jobs>t:job:completed', 't:job:completed>s:1', 't:job:completed>s:2']);
      expect(edge('p:jobs>t:job:completed').getAttribute('class')).toContain('stroke-primary');
      expect(edge('t:user:created>s:3').getAttribute('class')).not.toContain('stroke-primary');
      expect(node('p:jobs').className).not.toContain('opacity-50');
      expect(node('s:2').className).not.toContain('opacity-50');
      expect(node('s:0').className).toContain('opacity-50');
      expect(node('p:users').className).toContain('opacity-50');
      fireEvent.blur(node('t:job:completed'));
      expect(document.querySelector('[data-active]')).toBeNull();
      expect(node('s:0').className).not.toContain('opacity-50');
    });

    it('pointing at a node does the same', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      fireEvent.mouseEnter(node('s:3'));
      expect([...document.querySelectorAll('[data-active]')].map(e => (e as HTMLElement).dataset.edge).sort()).toEqual(['t:user:created>s:3', 't:user:deleted>s:3']);
      fireEvent.mouseLeave(node('s:3'));
      expect(document.querySelector('[data-active]')).toBeNull();
    });

    it('selecting a node keeps the highlight, and selecting it again lets go', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      fireEvent.click(node('p:store'));
      fireEvent.mouseLeave(node('p:store'));
      expect(node('p:store').getAttribute('aria-pressed')).toBe('true');
      expect([...document.querySelectorAll('[data-active]')]).toHaveLength(1);
      fireEvent.click(node('p:store'));
      expect(document.querySelector('[data-active]')).toBeNull();
    });
  });

  describe('links', () => {
    it('a selected type opens its Catalog entry', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      fireEvent.click(node('t:store:order.created'));
      const open = await screen.findByRole('link', { name: 'Open in the Catalog' });
      expect(open.getAttribute('href')).toBe('/events?tab=catalog&cq=store%3Aorder.created&ctype=store%3Aorder.created');
      fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
      expect(screen.queryByRole('link', { name: 'Open in the Catalog' })).toBeNull();
    });

    it('a selected flow or job opens its page', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      fireEvent.click(node('s:0'));
      expect((await screen.findByRole('link', { name: 'Open' })).getAttribute('href')).toBe('/x/flows/f1');
      fireEvent.click(node('s:2'));
      expect((await screen.findByRole('link', { name: 'Open' })).getAttribute('href')).toBe('/x/jobs/j1');
      // code has no page
      fireEvent.click(node('s:3'));
      expect(screen.queryByRole('link', { name: 'Open' })).toBeNull();
    });

    it('opening a type from the Catalog link shows its details', async () => {
      serve();
      await mount('/events?tab=catalog&cq=store%3Aorder.created&ctype=store%3Aorder.created');
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('store:order.created')).toBeTruthy();
      expect(where()).toContain('ctype');
      fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]);
      await waitFor(() => expect(where()).not.toContain('ctype'));
    });
  });

  describe('as a list', () => {
    it('carries the same content as lists, with links, and the choice is in the URL', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      fireEvent.click(screen.getByRole('button', { name: 'Show as list' }));
      await waitFor(() => expect(where()).toContain('mview=list'));
      expect(nodes()).toEqual([]);
      const list = screen.getByRole('region', { name: 'Map as a list' });
      expect(within(list).getByRole('region', { name: 'jobs' })).toBeTruthy();
      expect(within(list).getByRole('link', { name: 'job:completed' }).getAttribute('href')).toBe('/events/types/job%3Acompleted?from=map');
      expect(within(list).getAllByRole('link', { name: 'Open in the Catalog' })[0].getAttribute('href')).toContain('tab=catalog');
      expect(within(list).getAllByRole('link', { name: 'Nightly cleanup' })[0].getAttribute('href')).toBe('/x/jobs/j1');
      expect(within(list).getByRole('region', { name: 'Every event' })).toBeTruthy();
      expect(within(list).getByRole('region', { name: 'Subscribers that match no declared type' }).textContent).toContain('Ghost flow');
      expect(within(list).getAllByText('Nobody reacts')).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: 'Show as diagram' }));
      await waitFor(() => expect(nodes().length).toBeGreaterThan(0));
    });

    it('takes over on a phone, with no diagram and no switch', async () => {
      widthOf(500);
      serve();
      await mount('/events?tab=map');
      expect(await screen.findByRole('region', { name: 'Map as a list' })).toBeTruthy();
      expect(nodes()).toEqual([]);
      expect(screen.queryByRole('button', { name: 'Show as list' })).toBeNull();
    });
  });

  describe('limits and notes', () => {
    it('loads the catalog in pages up to 500 types and says when there are more', async () => {
      const big: EventCatalogItem[] = Array.from({ length: 600 }, (_, i) => ({ type: `bulk:t${String(i).padStart(3, '0')}`, source: 'bulk' }));
      serve({ catalog: big, catalogTotal: 600, list: SUBSCRIBERS, listTotal: 800 });
      await mount('/events?tab=map&mlive=0');
      const note = await screen.findByText(/at most 500 event types and 500 subscribers/);
      expect(note.textContent).toContain('600 types and 800 subscribers');
      const catalogCalls = calls.filter(c => c.includes('/events/catalog'));
      expect(catalogCalls).toHaveLength(5);
      expect(catalogCalls.every(c => c.includes('size=100'))).toBe(true);
      expect(calls.some(c => c.includes('/events/subscribers') && c.includes('size=500'))).toBe(true);
      expect(nodes().filter(n => n!.startsWith('t:'))).toHaveLength(500);
    });

    it('says nothing about a limit when everything is there', async () => {
      serve();
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      expect(screen.queryByText(/at most 500/)).toBeNull();
      expect(screen.queryByText(/may be incomplete/)).toBeNull();
    });

    it('says when a plugin did not answer in time', async () => {
      serve({ incomplete: true });
      await mount('/events?tab=map');
      expect(await screen.findByText(/subscribers may be incomplete/)).toBeTruthy();
    });

    it('says sockets are this copy\'s when the server runs several copies', async () => {
      serve({ instances: 3 });
      await mount('/events?tab=map');
      expect(await screen.findByText('Sockets are those of this copy only; the server runs 3 copies.')).toBeTruthy();
      cleanup();
      serve({ instances: 1 });
      await mount('/events?tab=map');
      await waitFor(() => expect(node('every')).toBeTruthy());
      expect(screen.queryByText(/this copy only/)).toBeNull();
    });
  });

  describe('states', () => {
    it('shows a skeleton while loading', async () => {
      serve();
      render(<I18nProvider><MemoryRouter initialEntries={['/events?tab=map']}><WebSocketProvider><EventsPage /></WebSocketProvider></MemoryRouter></I18nProvider>);
      // the first answers are not in yet
      expect(document.querySelector('[data-node]')).toBeNull();
      await act(async () => {});
      await waitFor(() => expect(document.querySelector('[data-node]')).not.toBeNull());
    });

    it('shows the error with Retry, and loads again on it', async () => {
      serve({ failMap: 500 });
      await mount('/events?tab=map');
      expect(await screen.findByText('The map could not be loaded')).toBeTruthy();
      options.failMap = undefined;
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(node('every')).toBeTruthy());
    });

    it('shows no access when the server refuses', async () => {
      serve({ failMap: 403 });
      await mount('/events?tab=map');
      await waitFor(() => expect(screen.queryByText('The map could not be loaded')).toBeNull());
      expect(await screen.findByText(/don't have access/)).toBeTruthy();
    });

    it('says the catalog is empty when there is nothing at all', async () => {
      serve({ catalog: [], list: [] });
      await mount('/events?tab=map');
      expect(await screen.findByText('The catalog has no events.')).toBeTruthy();
    });
  });
});

describe('Catalog: who reacts', () => {
  it('lists the subscribers that match the type, with kind, title as a link and source', async () => {
    serve();
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'store:order.created' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('link', { name: 'Notify on order' })).toBeTruthy());
    expect(within(dialog).getByRole('link', { name: 'Notify on order' }).getAttribute('href')).toBe('/x/flows/f1');
    expect(within(dialog).getByText('(flows)')).toBeTruthy();
    expect(within(dialog).getByText('Flow')).toBeTruthy();
    // a `*` subscriber matches every type, a pattern one shows its pattern
    expect(within(dialog).getByText('Sockets: 3')).toBeTruthy();
    expect(calls.some(c => c.includes('/events/subscribers?') && c.includes('type=store%3Aorder.created'))).toBe(true);
    // the delivery groups are not shown any more
    expect(within(dialog).queryByText('flows.triggers')).toBeNull();
  });

  it('says nothing reacts when no subscriber matches', async () => {
    serve({ list: [] });
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'payroll:run' }));
    expect(await within(await screen.findByRole('dialog')).findByText('Nothing reacts to it.')).toBeTruthy();
  });

  it('falls back to the delivery groups on a server without the route', async () => {
    serve({ subscribers: 'missing' });
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'store:order.created' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('flows.triggers')).toBeTruthy();
  });

  it('uses the groups for a person without events:admin, without asking for subscribers', async () => {
    granted = ['events:read'];
    serve();
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'store:order.created' }));
    expect(await within(await screen.findByRole('dialog')).findByText('flows.triggers')).toBeTruthy();
    expect(calls.some(c => c.includes('/events/subscribers'))).toBe(false);
  });
});
