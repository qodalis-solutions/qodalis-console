// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CodeEditorProps } from '@qodalis/console-kit';
import { PlainCodeEditor, json } from '@qodalis/console-kit/testing';
import { flush, mountPage, PG, rows, CAPS } from './saved/fixtures';
import { shortcutBindings, sheetEntries } from './shortcuts';
import { loadTabs } from './state/tabs';
import { createTranslations } from '@qodalis/console-kit';
import { messages } from './messages';

vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => <PlainCodeEditor {...props} />,
}));

const translate = createTranslations(messages, 'en').t;
const noop = () => undefined;

describe('shortcutBindings', () => {
  const all = shortcutBindings(translate, {
    run: noop, runStatement: noop, cancel: noop, save: noop, newTab: noop, closeTab: noop, gotoTab: noop, format: noop, explain: noop, help: noop,
  });

  it('binds the shortcuts of the brief, none of them the browser\'s own', () => {
    expect(all.map(b => b.keys)).toEqual([
      'Mod+Enter', 'Mod+Shift+Enter', 'Escape', 'Mod+S', 'Alt+N', 'Alt+W',
      'Alt+Shift+1', 'Alt+Shift+2', 'Alt+Shift+3', 'Alt+Shift+4', 'Alt+Shift+5', 'Alt+Shift+6', 'Alt+Shift+7', 'Alt+Shift+8', 'Alt+Shift+9',
      'Mod+Shift+F', 'Alt+X', '?',
    ]);
    for (const forbidden of ['Mod+T', 'Mod+W', 'Mod+N']) expect(all.map(b => b.keys)).not.toContain(forbidden);
  });

  // Keys the browsers or the systems keep: Chrome, Firefox and Safari on macOS, Windows and Linux (Mod is Ctrl or Cmd). Mod+S (Save
  // page) is the one binding the page takes on purpose: it is the save key of an editor, and saving the page's shell is no use.
  it('binds none of the keys the browsers and systems keep (the audit)', () => {
    const reserved = new Set([
      // tabs, windows, navigation, address bar, find, print, history, bookmarks, downloads, view source, reload, zoom, full screen
      ...['T', 'W', 'N', 'R', 'L', 'D', 'F', 'P', 'H', 'J', 'U', 'O', 'G', 'K', 'E', 'Q', 'M', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '+', '-', '=', '[', ']', 'Tab', 'PageUp', 'PageDown', 'Left', 'Right', 'Home'].map(k => `Mod+${k}`),
      ...['T', 'N', 'W', 'P', 'A', 'D', 'B', 'Delete', 'R', 'O', 'J', 'I', 'C', 'K', 'M', 'L', 'E'].map(k => `Mod+Shift+${k}`),
      // Alt: the menus of Firefox on Windows and Linux (File, Edit, View, History, Bookmarks, Tools, Help), Chrome's menu, the
      // address bar, the tabs on Linux, back and forward, home
      ...['F', 'E', 'V', 'S', 'B', 'T', 'H', 'D', 'Left', 'Right', 'Home', 'Tab', 'F4', 'Space', 'Enter', 'Up', 'Down'].map(k => `Alt+${k}`),
      ...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(k => `Alt+${k}`),
      'F1', 'F3', 'F5', 'F6', 'F11', 'F12',
    ]);
    const everything = shortcutBindings(translate, {
      run: noop, runStatement: noop, cancel: noop, save: noop, newTab: noop, closeTab: noop, gotoTab: noop, format: noop, explain: noop,
      help: noop, parameters: noop, diagram: noop, access: noop,
    });
    const taken = everything.map(b => b.keys).filter(k => reserved.has(k));
    expect(taken).toEqual([]);
    expect(everything.map(b => b.keys)).toContain('Mod+S');
  });

  it('leaves out what the page cannot do', () => {
    const some = shortcutBindings(translate, { newTab: noop, help: noop });
    expect(some.map(b => b.keys)).toEqual(['Alt+N', '?']);
    expect(shortcutBindings(translate, {}).length).toBe(0);
  });

  it('lets Mod+Enter, Mod+Shift+Enter, Mod+S, Mod+Shift+F and Escape work while typing; the Alt keys and "?" not', () => {
    const byKey = Object.fromEntries(all.map(b => [b.keys, b]));
    for (const keys of ['Mod+Enter', 'Mod+Shift+Enter', 'Mod+S', 'Mod+Shift+F', 'Escape']) expect(byKey[keys].inFields).toBe(true);
    for (const keys of ['Alt+N', 'Alt+W', 'Alt+X', 'Alt+Shift+1', 'Alt+Shift+8', 'Alt+Shift+9', '?']) expect(byKey[keys].inFields).toBeUndefined();
  });

  it('the sheet shows the nine tab keys as one line', () => {
    const entries = sheetEntries(all);
    expect(entries.filter(e => e.keys.startsWith('Alt+Shift+') && /\d/.test(e.keys))).toEqual([{ keys: 'Alt+Shift+1', label: 'Go to a tab by its number (1 to 9)' }]);
    expect(entries).toHaveLength(all.length - 8);
  });

  it('a dialog being open switches every binding off, and Escape follows canCancel', () => {
    let blocked = false;
    let running = false;
    const bindings = shortcutBindings(translate, { run: noop, cancel: noop, canCancel: () => running, blocked: () => blocked });
    const escape = bindings.find(b => b.keys === 'Escape')!;
    expect(escape.when!()).toBe(false);
    running = true;
    expect(escape.when!()).toBe(true);
    blocked = true;
    expect(escape.when!()).toBe(false);
    expect(bindings.find(b => b.keys === 'Mod+Enter')!.when!()).toBe(false);
  });
});

let unmount: (() => void) | undefined;
let page: Awaited<ReturnType<typeof mountPage>>;
const mount = async (options: Parameters<typeof mountPage>[0] = {}) => {
  page = await mountPage(options);
  unmount = page.unmount;
  return page;
};
const editor = () => screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(editor(), { target: { value: text } });
const tabNames = () => within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab').map(t => (t.textContent ?? '').replace('Unsaved changes', ''));
const active = () => within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab').find(t => t.getAttribute('aria-selected') === 'true')?.textContent?.replace('Unsaved changes', '');
/** A keydown on `target` (the page by default); false when a handler prevented the default. */
const key = (init: KeyboardEventInit, target: Element = document.body) => fireEvent.keyDown(target, init);
const executed = () => page.requests('/data-explorer/execute').map(r => r.body as { query: string });

beforeEach(() => localStorage.clear());
afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  document.body.innerHTML = '';
});

const slowResponse = () => {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>(r => { resolve = r; });
  return { promise, resolve };
};

describe('Escape and the boxes of the page', () => {
  it('does not cancel a run from a box of its own (a filter, a search, a parameter value); the editor keeps it', () => {
    const escape = shortcutBindings(translate, { cancel: noop, canCancel: () => true }).find(b => b.keys === 'Escape')!;
    expect(escape.when!()).toBe(true);
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    expect(escape.when!()).toBe(false);
    input.blur();
    const area = document.createElement('textarea');
    document.body.append(area);
    area.focus();
    expect(escape.when!()).toBe(true);
    input.remove();
    area.remove();
  });
});

describe('the page\'s shortcuts', () => {
  it('Escape in the result filter clears the box', async () => {
    await mount();
    type('SELECT 1');
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await screen.findByText('SELECT 1', { selector: '[role="gridcell"] span' });
    const filter = screen.getByRole('searchbox', { name: 'Filter rows…' }) as HTMLInputElement;
    fireEvent.change(filter, { target: { value: 'zzz' } });
    expect(await screen.findByText('No rows')).toBeTruthy();
    expect(key({ key: 'Escape' }, filter)).toBe(false);
    expect(filter.value).toBe('');
    expect(await screen.findByText('SELECT 1', { selector: '[role="gridcell"] span' })).toBeTruthy();
  });

  it('Escape in a search box clears the box and never cancels the run that is going on', async () => {
    const pending = slowResponse();
    await mount({ routes: { '/data-explorer/execute': (_body, init) => new Promise<Response>((resolve, reject) => { init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); void pending.promise.then(resolve); }) } });
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    const search = screen.getByRole('searchbox', { name: 'Search history' }) as HTMLInputElement;
    type('SELECT slow');
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await screen.findByRole('button', { name: 'Cancel' });
    search.focus();
    fireEvent.change(search, { target: { value: 'abc' } });
    expect(key({ key: 'Escape' }, search)).toBe(false);
    expect(search.value).toBe('');
    // With the box empty Escape is still the box's, not the run's
    key({ key: 'Escape' }, search);
    await flush();
    expect(page.requests('/data-explorer/cancel')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    // From the editor it does cancel
    editor().focus();
    key({ key: 'Escape' }, editor());
    await waitFor(() => expect(page.requests('/data-explorer/cancel')).toHaveLength(1));
    pending.resolve(rows('x'));
  });

  it('Ctrl+Enter and Alt+X with the focus outside the editor use the selection, as the buttons do', async () => {
    const explain = vi.fn(() => json({ source: 'pg', format: 'text', text: 'Seq Scan', raw: {} }));
    await mount({ sources: [{ ...PG, capabilities: { ...CAPS, explain: true } }], routes: { '/data-explorer/explain': explain } });
    type('SELECT 1; SELECT 2');
    editor().setSelectionRange(10, 18);
    fireEvent.select(editor());
    key({ key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(executed().map(b => b.query)).toEqual(['SELECT 2']));
    await flush();
    key({ key: 'x', altKey: true });
    await waitFor(() => expect(explain).toHaveBeenCalledTimes(1));
    expect(page.requests('/data-explorer/explain')[0].body).toMatchObject({ query: 'SELECT 2' });
  });


  it('Ctrl+Enter with the focus elsewhere runs the tab, Ctrl+Shift+Enter the statement under the cursor', async () => {
    await mount();
    type('SELECT 1; SELECT 2');
    key({ key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(executed().map(b => b.query)).toEqual(['SELECT 1; SELECT 2']));
    await flush();
    editor().setSelectionRange(12, 12);
    key({ key: 'Enter', ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(executed().map(b => b.query)).toEqual(['SELECT 1; SELECT 2', 'SELECT 2']));
  });

  it('in the editor Ctrl+Enter runs once (the editor handles it and the page leaves it)', async () => {
    await mount();
    type('SELECT 1');
    key({ key: 'Enter', ctrlKey: true }, editor());
    await flush();
    expect(executed()).toHaveLength(1);
  });

  it('Ctrl+S saves (opens the form for a new query), and the browser\'s own save is prevented', async () => {
    await mount();
    type('SELECT 1');
    const notPrevented = key({ key: 's', ctrlKey: true }, editor());
    expect(notPrevented).toBe(false);
    expect(await screen.findByRole('dialog', { name: 'Save query' })).toBeTruthy();
  });

  it('Ctrl+S on a tab without text does nothing but still keeps the browser\'s dialog away', async () => {
    await mount();
    expect(key({ key: 's', ctrlKey: true })).toBe(false);
    await flush();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Alt+N opens a tab and Alt+W closes it (a clean one at once)', async () => {
    await mount();
    key({ key: 'n', altKey: true });
    expect(tabNames()).toEqual(['Query 1', 'Query 2']);
    key({ key: 'w', altKey: true });
    await waitFor(() => expect(tabNames()).toEqual(['Query 1']));
  });

  it('Alt+W on a tab whose text changed asks first', async () => {
    await mount();
    type('SELECT unsaved');
    key({ key: 'w', altKey: true });
    const ask = await screen.findByRole('dialog', { name: 'Close this tab?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(tabNames()).toEqual(['Query 1']);
    key({ key: 'w', altKey: true });
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(editor().value).toBe(''));
  });

  it('Alt keys do not work while an editable element has the focus, and never take the character Option types there', async () => {
    await mount();
    type('db.users.find(');
    // German Mac: Option+8 and Option+9 type [ and ], Option+7 types |, Option+E an accent
    const cases: [KeyboardEventInit, string][] = [
      [{ key: '[', code: 'Digit8', altKey: true, shiftKey: true }, 'Alt+Shift+8'],
      [{ key: ']', code: 'Digit9', altKey: true, shiftKey: true }, 'Alt+Shift+9'],
      [{ key: '|', code: 'Digit7', altKey: true, shiftKey: true }, 'Alt+Shift+7'],
      [{ key: 'Dead', code: 'KeyX', altKey: true }, 'Alt+X'],
      [{ key: 'Dead', code: 'KeyN', altKey: true }, 'Alt+N'],
      [{ key: '∑', code: 'KeyW', altKey: true }, 'Alt+W'],
    ];
    for (const [init] of cases) expect(key(init, editor())).toBe(true);
    // Not in the code editor's contenteditable either
    const surface = document.createElement('div');
    surface.setAttribute('contenteditable', 'true');
    document.body.append(surface);
    expect(key({ key: '{', code: 'Digit8', altKey: true }, surface)).toBe(true);
    expect(key({ key: 'ˆ', code: 'KeyN', altKey: true }, surface)).toBe(true);
    surface.remove();
    // A parameter box (an input) is an editable element too
    const input = document.createElement('input');
    document.body.append(input);
    expect(key({ key: '€', code: 'KeyX', altKey: true }, input)).toBe(true);
    input.remove();
    expect(tabNames()).toEqual(['Query 1']);
    // With the focus elsewhere the physical key counts, whatever Option types
    expect(key({ key: 'Dead', code: 'KeyN', altKey: true })).toBe(false);
    expect(tabNames()).toEqual(['Query 1', 'Query 2']);
    expect(key({ key: '¡', code: 'Digit1', altKey: true, shiftKey: true })).toBe(false);
    expect(active()).toBe('Query 1');
  });

  it('Mod+Enter, Mod+Shift+F and Mod+S still work in the editor', async () => {
    await mount();
    type('select a from t');
    expect(key({ key: 'F', ctrlKey: true, shiftKey: true }, editor())).toBe(false);
    expect(key({ key: 's', ctrlKey: true }, editor())).toBe(false);
  });

  it('Alt+Shift+1 to Alt+Shift+9 switch to that tab, and a number with no tab does nothing', async () => {
    await mount();
    for (let n = 0; n < 2; n++) key({ key: 'n', altKey: true });
    expect(active()).toBe('Query 3');
    key({ key: '!', code: 'Digit1', altKey: true, shiftKey: true });
    expect(active()).toBe('Query 1');
    key({ key: '@', code: 'Digit2', altKey: true, shiftKey: true });
    expect(active()).toBe('Query 2');
    key({ key: '(', code: 'Digit9', altKey: true, shiftKey: true });
    expect(active()).toBe('Query 2');
    // Option on a Mac types another character: the physical key counts
    key({ key: '¡', code: 'Digit1', altKey: true, shiftKey: true });
    expect(active()).toBe('Query 1');
  });

  it('does not take Ctrl+T, Ctrl+W or Ctrl+N', async () => {
    await mount();
    for (const k of ['t', 'w', 'n']) expect(key({ key: k, ctrlKey: true })).toBe(true);
    expect(tabNames()).toEqual(['Query 1']);
  });

  it('Ctrl+Shift+F formats the query', async () => {
    await mount();
    type('select a, b from t where x = 1');
    key({ key: 'F', ctrlKey: true, shiftKey: true }, editor());
    await waitFor(() => expect(editor().value).not.toBe('select a, b from t where x = 1'));
    expect(editor().value.toLowerCase()).toContain('from t');
  });

  it('Alt+X explains the query, only for a source that can', async () => {
    const explain = vi.fn(() => json({ source: 'pg', format: 'text', text: 'Seq Scan', raw: {} }));
    const explaining = { ...PG, capabilities: { ...CAPS, explain: true } };
    await mount({ sources: [explaining], routes: { '/data-explorer/explain': explain } });
    type('SELECT 1');
    key({ key: 'x', altKey: true });
    await waitFor(() => expect(explain).toHaveBeenCalledTimes(1));
    expect(executed()).toHaveLength(0);
  });

  it('Alt+X does nothing for a source without Explain, and the sheet does not list it', async () => {
    const explain = vi.fn(() => json({}));
    await mount({ routes: { '/data-explorer/explain': explain } });
    type('SELECT 1');
    key({ key: 'x', altKey: true });
    await flush();
    expect(explain).not.toHaveBeenCalled();
    key({ key: '?' });
    const sheet = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(sheet).queryByText('Explain the query')).toBeNull();
    expect(within(sheet).getByText('Format the query')).toBeTruthy();
  });

  describe('Escape', () => {
    const slow = () => {
      let resolve!: (r: Response) => void;
      const promise = new Promise<Response>(r => { resolve = r; });
      return { promise, resolve };
    };

    it('cancels the running query of the tab', async () => {
      const pending = slow();
      await mount({ routes: { '/data-explorer/execute': (_b, init) => new Promise<Response>((resolve, reject) => { init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); void pending.promise.then(resolve); }) } });
      type('SELECT slow');
      fireEvent.click(screen.getByRole('button', { name: 'Run' }));
      await screen.findByRole('button', { name: 'Cancel' });
      key({ key: 'Escape' }, editor());
      await screen.findByText('Cancelled');
      expect(page.requests('/data-explorer/cancel')).toHaveLength(1);
    });

    it('does nothing when nothing runs', async () => {
      await mount();
      type('SELECT 1');
      key({ key: 'Escape' }, editor());
      await flush();
      expect(page.requests('/data-explorer/cancel')).toHaveLength(0);
    });

    it('is left to a menu that is open: the menu closes and the run goes on', async () => {
      const pending = slow();
      await mount({ routes: { '/data-explorer/execute': () => pending.promise } });
      type('SELECT slow');
      fireEvent.click(screen.getByRole('button', { name: 'Run' }));
      await screen.findByRole('button', { name: 'Cancel' });
      fireEvent.click(screen.getByRole('button', { name: 'More save options' }));
      const menu = await screen.findByRole('menu');
      fireEvent.keyDown(within(menu).getAllByRole('menuitem')[0], { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
      expect(page.requests('/data-explorer/cancel')).toHaveLength(0);
      pending.resolve(rows('SELECT slow'));
      await screen.findByRole('button', { name: 'Run' });
    });

    it('is left to a dialog that is open', async () => {
      const pending = slow();
      await mount({ routes: { '/data-explorer/execute': () => pending.promise } });
      type('SELECT slow');
      fireEvent.click(screen.getByRole('button', { name: 'Run' }));
      await screen.findByRole('button', { name: 'Cancel' });
      key({ key: 's', ctrlKey: true });
      const form = await screen.findByRole('dialog', { name: 'Save query' });
      key({ key: 'Escape' }, within(form).getByRole('textbox', { name: 'Name' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(page.requests('/data-explorer/cancel')).toHaveLength(0);
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
      pending.resolve(rows('x'));
    });
  });

  describe('the sheet', () => {
    it('opens with "?" and lists the bindings with their keys', async () => {
      await mount();
      expect(screen.queryByRole('dialog')).toBeNull();
      key({ key: '?', shiftKey: true });
      const sheet = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
      for (const label of ['Run (the selection, else everything)', 'Run the statement under the cursor', 'Cancel the running query', 'Save the query', 'New tab', 'Close the tab', 'Go to a tab by its number (1 to 9)', 'Format the query', 'Show the keyboard shortcuts']) {
        expect(within(sheet).getByText(label)).toBeTruthy();
      }
      expect(within(sheet).getAllByText('Enter').length).toBe(2);
      expect(within(sheet).getAllByText('Alt').length).toBeGreaterThan(2);
      fireEvent.keyDown(sheet, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('opens from the keyboard button in the tab strip', async () => {
      await mount();
      fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
      expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
    });

    it('does not open while typing in the editor or in a search box', async () => {
      await mount();
      key({ key: '?', shiftKey: true }, editor());
      key({ key: '?', shiftKey: true }, screen.getByRole('searchbox', { name: 'Search saved queries' }));
      await flush();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('lists no binding for a tab that has no editor (an object tab): no Run, no Save', async () => {
      const objects = { ...PG, capabilities: { ...CAPS, objects: true, describe: true, browse: 'page' as const } };
      await mount({
        sources: [objects],
        path: '/?source=pg&object=users',
        routes: {
          '/data-explorer/objects': () => json({ source: 'pg', items: [{ name: 'users', label: 'users', type: 'table' }], total: 1 }),
          '/objects/browse': () => json({ success: true, source: 'pg', columns: ['id'], rows: [[1]], rowCount: 1, truncated: false, size: 50, page: 1, executionTime: 1 }),
        },
      });
      await screen.findByRole('tab', { name: /users/ });
      await waitFor(() => expect(tabNames()).toContain('users'));
      key({ key: '?', shiftKey: true });
      const sheet = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
      expect(within(sheet).queryByText('Save the query')).toBeNull();
      expect(within(sheet).queryByText('Run (the selection, else everything)')).toBeNull();
      expect(within(sheet).getByText('New tab')).toBeTruthy();
    });
  });

  it('keeps the shortcuts off while a dialog is open (Alt+N does not add a tab behind the form)', async () => {
    await mount();
    type('SELECT 1');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('dialog', { name: 'Save query' });
    key({ key: 'n', altKey: true });
    expect(tabNames()).toEqual(['Query 1']);
  });

  it('is bound once: a tab\'s state is not lost by the binding (tabs kept after Alt+N)', async () => {
    await mount();
    key({ key: 'n', altKey: true });
    await flush(350);
    expect(loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs).toHaveLength(2);
  });
});
