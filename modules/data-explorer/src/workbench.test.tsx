// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PHONE_QUERY, type CodeEditorProps } from '@qodalis/console-kit';
import { PlainCodeEditor, chooseOption, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import extension from './index';
import { loadTabs, saveTabs, MAX_TABS, type Tab } from './state/tabs';

// CodeMirror is covered by the kit's tests; here the SQL editor is a text area
vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => <PlainCodeEditor {...props} />,
}));

// No `capabilities`, `kind` or `terms`: what a server from before the workbench sends
const SOURCES = [
  { name: 'demo-sqlite', description: 'Demo SQLite database', language: 'sql', defaultOutputFormat: 'table', templates: [], parameters: [], readOnly: true, canExport: true, dialect: 'sqlite' },
  { name: 'cache', description: 'Redis', language: 'redis', defaultOutputFormat: 'json', templates: [], parameters: [], readOnly: false },
];

type Execute = (body: { source: string; query: string; parameters?: Record<string, unknown> }) => Response | Promise<Response>;
const rowsFor = (query: string) => json({ success: true, source: 'demo-sqlite', executionTime: 1, columns: ['q'], rows: [[query]], rowCount: 1, truncated: false, error: null });

let sources: unknown[];
let execute: Execute;
let consoleState: ReturnType<typeof fakeConsole>;
let unmount: (() => void) | undefined;
let schemaCalls: string[] = [];

async function mount(path = '/') {
  consoleState = fakeConsole('data-explorer', {
    path,
    server: (p, init) => {
      if (p.endsWith('/data-explorer/sources')) return json(sources);
      if (p.includes('/data-explorer/schema')) {
        schemaCalls.push(p);
      }
      if (p.endsWith('/data-explorer/execute')) return execute(JSON.parse(String(init?.body)));
      return json({ error: 'not found' }, 404);
    },
  });
  unmount = await mountExtension(extension, consoleState.context);
  await screen.findByRole('tablist', { name: 'Query tabs' });
}
const remount = async (path = '/') => {
  act(() => unmount?.());
  unmount = undefined;
  await mount(path);
};

const tabs = () => within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab');
const tabNames = () => tabs().map(t => t.textContent?.replace('Unsaved changes', '') ?? '');
const tab = (name: RegExp | string) => within(screen.getByRole('tablist', { name: 'Query tabs' })).getByRole('tab', { name });
const editor = () => screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement;
const addButton = () => screen.getByRole('button', { name: 'New tab' }) as HTMLButtonElement;
const type = (text: string) => fireEvent.change(editor(), { target: { value: text } });
const storedTabs = () => loadTabs('1', '', 'demo-sqlite', { id: 'x', title: 'x' });
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 350)); });

beforeEach(() => {
  localStorage.clear();
  schemaCalls = [];
  sources = SOURCES;
  execute = body => rowsFor(body.query);
});

afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  document.body.innerHTML = '';
});

describe('tabs', () => {
  it('opens with one empty query tab for the first source', async () => {
    await mount();
    expect(tabNames()).toEqual(['Query 1']);
    expect(editor().value).toBe('');
    expect(screen.getByRole('combobox', { name: 'Source' }).textContent).toContain('demo-sqlite');
  });

  it('survives a remount with its texts, titles and active tab', async () => {
    await mount();
    type('SELECT 1');
    fireEvent.click(addButton());
    type('SELECT 2');
    fireEvent.doubleClick(tab(/Query 2/));
    const field = screen.getByRole('textbox', { name: 'Query 2' });
    fireEvent.change(field, { target: { value: 'Orders' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    await remount();
    expect(tabNames()).toEqual(['Query 1', 'Orders']);
    expect(tab(/Orders/).getAttribute('aria-selected')).toBe('true');
    expect(editor().value).toBe('SELECT 2');
    fireEvent.click(tab(/Query 1/));
    expect(editor().value).toBe('SELECT 1');
  });

  it('saves the tabs a moment after a change (not on every key)', async () => {
    await mount();
    type('SELECT 1');
    expect(storedTabs().tabs[0].text).toBe('');
    await flush();
    expect(storedTabs().tabs[0].text).toBe('SELECT 1');
  });

  it('adds a tab for the source of the active one, and names it with the next free number', async () => {
    await mount();
    await chooseOption('Source', 'cache');
    fireEvent.click(addButton());
    expect(tabNames()).toEqual(['Query 1', 'Query 2']);
    expect(tab(/Query 2/).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('combobox', { name: 'Source' }).textContent).toContain('cache');
    expect(editor().value).toBe('');
  });

  it('renames a tab with F2 and Enter, and keeps the old title on Escape', async () => {
    await mount();
    fireEvent.keyDown(tab(/Query 1/), { key: 'F2' });
    const field = screen.getByRole('textbox', { name: 'Query 1' });
    fireEvent.change(field, { target: { value: 'Users' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(tabNames()).toEqual(['Users']);
    fireEvent.keyDown(tab(/Users/), { key: 'F2' });
    const again = screen.getByRole('textbox', { name: 'Users' });
    fireEvent.change(again, { target: { value: 'Other' } });
    fireEvent.keyDown(again, { key: 'Escape' });
    expect(tabNames()).toEqual(['Users']);
  });

  it('closes a clean tab at once', async () => {
    await mount();
    fireEvent.click(addButton());
    fireEvent.click(screen.getByRole('button', { name: 'Close Query 2' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(tabNames()).toEqual(['Query 1']);
  });

  it('asks before closing a tab whose text changed: Cancel keeps it, Close discards it', async () => {
    await mount();
    type('SELECT 1');
    fireEvent.click(screen.getByRole('button', { name: 'Close Query 1' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Close this tab?')).toBeTruthy();
    expect(within(dialog).getByText(/changed and is not saved/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(tabNames()).toEqual(['Query 1']);
    expect(editor().value).toBe('SELECT 1');

    fireEvent.click(screen.getByRole('button', { name: 'Close Query 1' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(editor().value).toBe(''));
    expect(tabNames()).toEqual(['Query 1']);
  });

  it('a tab is clean again after its text ran', async () => {
    await mount();
    type('SELECT 1');
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await screen.findByText('1 row');
    fireEvent.click(screen.getByRole('button', { name: 'Close Query 1' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps separate text, parameters and results per tab, and each tab runs on its own', async () => {
    let answerFirst!: (r: Response) => void;
    execute = body => (body.query === 'SELECT @a' ? new Promise<Response>(r => { answerFirst = r; }) : rowsFor(body.query));
    await mount();
    type('SELECT @a');
    { const b = screen.getByRole('button', { name: /Parameters/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); }
    fireEvent.change(screen.getByLabelText('a'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    // The running tab shows a timer and Stop waiting (this source has no capabilities) instead of Run
    expect(screen.getByRole('button', { name: 'Stop waiting' })).toBeTruthy();

    // A second tab can run while the first is still running
    fireEvent.click(addButton());
    type('SELECT 2');
    expect((screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await screen.findByText('SELECT 2', { selector: '[role="gridcell"] span' })).toBeTruthy();
    expect(screen.queryAllByLabelText('Name')).toHaveLength(0);

    await act(async () => answerFirst(rowsFor('SELECT @a')));
    // Back on the first tab: its text, parameter and result
    fireEvent.click(tab(/Query 1/));
    expect(editor().value).toBe('SELECT @a');
    expect(await screen.findByText('SELECT @a', { selector: '[role="gridcell"] span' })).toBeTruthy();
    expect(screen.queryByText('SELECT 2', { selector: '[role="gridcell"] span' })).toBeNull();
    { const b = screen.getByRole('button', { name: /Parameters/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); }
    expect((screen.getByLabelText('a') as HTMLInputElement).value).toBe('x');
    fireEvent.click(tab(/Query 2/));
    expect(editor().value).toBe('SELECT 2');
  });

  it('stops adding at 20 tabs, with the reason as the button title', async () => {
    const many: Tab[] = Array.from({ length: MAX_TABS - 1 }, (_, i) => ({ id: `t${i}`, title: `Tab ${i}`, kind: 'query', source: 'demo-sqlite', text: '', baseline: '' }));
    saveTabs('1', '', { tabs: many, active: 't0' });
    await mount();
    expect(addButton().disabled).toBe(false);
    fireEvent.click(addButton());
    expect(tabs()).toHaveLength(MAX_TABS);
    expect(addButton().disabled).toBe(true);
    expect(addButton().title).toContain('20');
    fireEvent.click(screen.getByRole('button', { name: 'Close Query 1' }));
    expect(addButton().disabled).toBe(false);
  });
});

describe('source', () => {
  it('changes only the active tab', async () => {
    await mount();
    fireEvent.click(addButton());
    await chooseOption('Source', 'cache');
    expect(editor().tagName).toBe('TEXTAREA');
    fireEvent.click(tab(/Query 1/));
    expect(screen.getByRole('combobox', { name: 'Source' }).textContent).toContain('demo-sqlite');
    fireEvent.click(tab(/Query 2/));
    expect(screen.getByRole('combobox', { name: 'Source' }).textContent).toContain('cache');
    await flush();
    expect(storedTabs().tabs.map(t => t.source)).toEqual(['demo-sqlite', 'cache']);
  });

  it('shows the source of an older server (no capabilities) with its badges and today\'s controls', async () => {
    await mount();
    const nav = screen.getByRole('navigation', { name: 'Sources' });
    expect(within(nav).getByText('Read-only')).toBeTruthy();
    expect(within(nav).getByText('sqlite')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Run' })).toBeTruthy();
    // the parameters panel appears with the first parameter of the text, not before
    expect(screen.queryByRole('region', { name: 'Parameters' })).toBeNull();
    type('select @x');
    expect(screen.getByRole('button', { name: /Parameters/ })).toBeTruthy();
    expect(screen.getByRole('separator', { name: 'Resize the source pane' })).toBeTruthy();
    expect(screen.getByRole('separator', { name: 'Resize the editor' })).toBeTruthy();
  });

  it('shows what kind of source it is, with its name (relational, key-value, ...)', async () => {
    await mount();
    const nav = () => screen.getByRole('navigation', { name: 'Sources' });
    expect(within(nav()).getByRole('img', { name: 'Relational database' })).toBeTruthy();
    await chooseOption('Source', 'cache');
    expect(within(nav()).getByRole('img', { name: 'Key-value store' })).toBeTruthy();
    expect(within(nav()).queryByRole('img', { name: 'Relational database' })).toBeNull();
  });

  it('says so when the source of a tab is gone, keeps its text, and lets the tab move or close', async () => {
    saveTabs('1', '', {
      tabs: [
        { id: 'a', title: 'Old', kind: 'query', source: 'removed', text: 'SELECT 42', baseline: 'SELECT 42' },
        { id: 'b', title: 'Fine', kind: 'query', source: 'demo-sqlite', text: '', baseline: '' },
      ],
      active: 'a',
    });
    await mount();
    expect(screen.getByText('This source is not available.')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Query' })).toBeNull();

    await chooseOption('Move to another source', 'cache');
    expect(screen.queryByText('This source is not available.')).toBeNull();
    expect(editor().value).toBe('SELECT 42');
    expect(screen.getByRole('combobox', { name: 'Source' }).textContent).toContain('cache');

    // Another orphan, closed
    act(() => unmount?.());
    sources = [SOURCES[0]];
    await mount();
    expect(screen.getByText('This source is not available.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close tab' }));
    expect(tabNames()).toEqual(['Fine']);
    expect(screen.queryByText('This source is not available.')).toBeNull();
  });
});

describe('stored state', () => {
  it.each([
    ['corrupt JSON', '{not json'],
    ['not an object', '42'],
    ['tabs missing fields', JSON.stringify({ tabs: [{ id: 'a' }], active: 'a' })],
  ])('opens with one empty tab when the stored tabs are %s', async (_name, stored) => {
    localStorage.setItem('qodalis-console.data-explorer.tabs..1', stored);
    await mount();
    expect(tabNames()).toEqual(['Query 1']);
    expect(editor().value).toBe('');
  });

  it('opens when the storage is blocked', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    try {
      await mount();
      expect(tabNames()).toEqual(['Query 1']);
      type('SELECT 1');
      await flush();
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});

describe('URL', () => {
  const params = () => new URL(consoleState.state.path, 'http://host').searchParams;

  it('follows the active tab with source and tab id', async () => {
    await mount();
    await flush();
    const first = storedTabs().tabs[0].id;
    expect(params().get('source')).toBe('demo-sqlite');
    expect(params().get('tab')).toBe(first);
    fireEvent.click(addButton());
    await chooseOption('Source', 'cache');
    await flush();
    const second = storedTabs().tabs[1].id;
    expect(params().get('source')).toBe('cache');
    expect(params().get('tab')).toBe(second);
    fireEvent.click(tab(/Query 1/));
    expect(params().get('tab')).toBe(first);
    expect(params().get('source')).toBe('demo-sqlite');
  });

  it('shows the tab in ?tab=', async () => {
    saveTabs('1', '', {
      tabs: [
        { id: 'a', title: 'First', kind: 'query', source: 'demo-sqlite', text: 'one', baseline: '' },
        { id: 'b', title: 'Second', kind: 'query', source: 'demo-sqlite', text: 'two', baseline: '' },
      ],
      active: 'a',
    });
    await mount('/?source=demo-sqlite&tab=b');
    expect(tab(/Second/).getAttribute('aria-selected')).toBe('true');
    expect(editor().value).toBe('two');
  });

  it('opens ?source=&query= in a new tab that is not run, and removes query from the URL', async () => {
    let calls = 0;
    execute = body => { calls++; return rowsFor(body.query); };
    await mount('/?source=cache&query=GET%20greeting');
    expect(tabNames()).toEqual(['Query 1', 'Query 2']);
    expect(tab(/Query 2/).getAttribute('aria-selected')).toBe('true');
    expect(editor().value).toBe('GET greeting');
    expect(params().has('query')).toBe(false);
    expect(params().get('source')).toBe('cache');
    await flush();
    expect(params().get('tab')).toBe(storedTabs().active);
    expect(calls).toBe(0);
    // Staying on the page does not open it again
    fireEvent.click(tab(/Query 1/));
    expect(tabNames()).toEqual(['Query 1', 'Query 2']);
  });

  it('shows the first tab of ?source= or opens one', async () => {
    saveTabs('1', '', {
      tabs: [
        { id: 'a', title: 'First', kind: 'query', source: 'demo-sqlite', text: '', baseline: '' },
        { id: 'b', title: 'Cached', kind: 'query', source: 'cache', text: 'GET k', baseline: '' },
      ],
      active: 'a',
    });
    await mount('/?source=cache');
    expect(tab(/Cached/).getAttribute('aria-selected')).toBe('true');
    expect(tabNames()).toEqual(['First', 'Cached']);
  });

  it('keeps the legacy schema and row paging parameters', async () => {
    await mount('/?schemapage=2&rowspage=3');
    expect(params().get('schemapage')).toBe('2');
    expect(params().get('rowspage')).toBe('3');
    expect(params().get('tab')).toBeTruthy();
  });
});

describe('maximising an area', () => {
  const storedLayout = () => JSON.parse(localStorage.getItem('qodalis-console.data-explorer.layout') ?? '{}') as { maximized?: string | null };
  const hiddenAncestor = (el: Element) => el.closest('[hidden]');

  it('maximises the editor or the results (the other is hidden, not unmounted), and the same button restores both', async () => {
    await mount();
    type('SELECT 1');
    const textarea = editor();
    fireEvent.click(screen.getByRole('button', { name: 'Maximize the editor' }));
    expect(storedLayout().maximized).toBe('editor');
    expect(screen.getByRole('button', { name: 'Restore' }).getAttribute('aria-pressed')).toBe('true');
    expect(hiddenAncestor(screen.getByText('Run a query to see its result here.'))).not.toBeNull();
    expect(hiddenAncestor(textarea)).toBeNull();
    // Only one Restore: the button of the maximised area (the other area, its button with it, is hidden)
    expect(screen.getAllByRole('button', { name: 'Restore' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Maximize the results' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(storedLayout().maximized).toBeNull();
    expect(hiddenAncestor(screen.getByText('Run a query to see its result here.'))).toBeNull();
    expect(editor()).toBe(textarea);

    fireEvent.click(screen.getByRole('button', { name: 'Maximize the results' }));
    expect(storedLayout().maximized).toBe('results');
    expect(hiddenAncestor(textarea)).not.toBeNull();
    expect(hiddenAncestor(screen.getByText('Run a query to see its result here.'))).toBeNull();
    expect(textarea.isConnected).toBe(true);
    expect(textarea.value).toBe('SELECT 1');
  });

  it('Escape does not restore it, and it is kept for the next visit', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Maximize the results' }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(storedLayout().maximized).toBe('results');
    await remount();
    expect(screen.getByRole('button', { name: 'Restore' })).toBeTruthy();
    expect(hiddenAncestor(screen.getByRole('textbox', { name: 'Query', hidden: true }))).not.toBeNull();
  });
});

describe('phone', () => {
  const original = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: query === PHONE_QUERY,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => { window.matchMedia = original; });

  it('has three tabs, one area at a time, and moves to Results after a run', async () => {
    await mount();
    const areas = within(screen.getByRole('tablist', { name: 'Workbench area' })).getAllByRole('tab');
    expect(areas.map(t => t.textContent)).toEqual(['Objects', 'Query', 'Results']);
    expect(areas[1].getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('separator')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Sources' })).toBeNull();

    type('SELECT 1');
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await screen.findByText('1 row')).toBeTruthy();
    expect(areas[2].getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('textbox', { name: 'Query' })).toBeNull();

    fireEvent.click(areas[0]);
    expect(screen.getByRole('navigation', { name: 'Sources' })).toBeTruthy();
    fireEvent.click(areas[1]);
    expect(editor().value).toBe('SELECT 1');
  });
});

describe('refresh', () => {
  it('asks the server to read the schema of a SQL source again (refresh=1 on its first page only), for the editor completion', async () => {
    await mount();
    await waitFor(() => expect(schemaCalls.length).toBeGreaterThan(0));
    expect(schemaCalls.some(u => u.includes('refresh'))).toBe(false);
    schemaCalls = [];
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(schemaCalls.filter(u => u.includes('refresh=1'))).toHaveLength(1));
    expect(schemaCalls.find(u => u.includes('refresh=1'))).toContain('page=1&');
  });
});
