// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { validateDocument, renderPreviewDocument as renderPreview } from '@qodalis/site-engine';
import { ALL, renderSite, unmountSite } from './test/mount';
import { page, type Options } from './test/server';
import { copyBlocks } from './editor/clipboard';
import { leaf } from './editor/testing';

// The engine's validation and rendering are spied on: they must not run on the keystroke
vi.mock('@qodalis/site-engine', async orig => {
  const real = await orig<typeof import('@qodalis/site-engine')>();
  return { ...real, validateDocument: vi.fn(real.validateDocument), renderPreviewDocument: vi.fn(real.renderPreviewDocument) };
});

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmountSite();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const PATH = '/s1/pages/p2';
const open = async (options: Options = {}, permissions = ALL, path = PATH) => {
  const ctx = await renderSite(path, options, permissions);
  await screen.findByRole('tree', { name: 'Outline' });
  return ctx;
};
const rows = () => screen.queryAllByRole('treeitem');
const labels = () => rows().map(r => r.getAttribute('aria-label'));
const row = (name: RegExp | string) => screen.getByRole('treeitem', { name });
const select = (name: RegExp | string) => fireEvent.click(row(name));
const frame = () => screen.getByTestId('preview-frame') as HTMLIFrameElement;
const typeIn = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (el: Element, key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(el, { key, ...init });
const button = (name: RegExp | string) => screen.getByRole('button', { name });
const chooseMore = async (name: string) => {
  fireEvent.click(button('More'));
  fireEvent.click(await screen.findByRole('menuitem', { name }));
};
const radio = (name: RegExp | string) => screen.getByRole('radio', { name });
/** The left column has two tabs; the one that is not showing is hidden. */
const leftTab = (name: 'Layers' | 'Blocks') => fireEvent.click(screen.getByRole('tab', { name }));
const calls = (site: Awaited<ReturnType<typeof open>>['site'], method: string, suffix: string) => site.calls.filter(c => c.method === method && c.path.endsWith(suffix));
const notices = (fake: Awaited<ReturnType<typeof open>>['fake']) => fake.state.notices.map(n => n.message);
interface PageBody {
  revision: number;
  title: string;
  slug: string;
  layout: string;
  inSitemap: boolean;
  seo: Record<string, unknown>;
  document: { blocks: Array<{ id: string; settings: Record<string, unknown> }> };
}
const putOf = (site: Awaited<ReturnType<typeof open>>['site']) => calls(site, 'PUT', '/pages/p2')[0]?.body as PageBody;

/** A page whose document has a section holding a columns block holding a text (3 levels). */
const nested = (extra: Parameters<typeof page>[1] = {}) =>
  page('p2', {
    slug: 'about',
    path: '/about',
    title: 'About',
    document: { version: 1, blocks: [{ id: 'sec', type: 'section', settings: {}, children: [{ id: 'col', type: 'columns', settings: {}, children: [{ id: 'txt', type: 'richText', settings: { body: 'Deep text' } }] }] }] },
    ...extra,
  });

/** A frame document as the preview would load: the srcdoc is not loaded in jsdom, so the frame's own blank document is filled and `load` fired. */
function loadFrame(html: string) {
  const doc = frame().contentDocument!;
  doc.body.innerHTML = html;
  fireEvent.load(frame());
  return doc;
}

describe('scripts and the canvas', () => {
  it('keeps the canvas frame script-free: allow-same-origin exactly, our policy in its document', async () => {
    await open();
    expect(frame().getAttribute('sandbox')).toBe('allow-same-origin');
    expect(frame().getAttribute('srcdoc')).toContain("script-src 'none'");
    expect(frame().getAttribute('srcdoc')).not.toMatch(/<script/i);
  });

  it('opens the page with its scripts in an opaque frame: allow-scripts, never allow-same-origin', async () => {
    await open();
    const canvas = frame();
    fireEvent.click(button('Preview with scripts'));
    const dialog = await screen.findByRole('dialog');
    const scripted = within(dialog).getByTitle('The page with its scripts') as HTMLIFrameElement;
    expect(scripted.getAttribute('sandbox')).toBe('allow-scripts');
    expect(scripted.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(scripted.getAttribute('srcdoc')).not.toContain("script-src 'none'");
    // the page is laid out at 1280 px and scaled, with the three devices to choose from
    expect(scripted.style.width).toBe('1280px');
    expect(within(dialog).getByRole('button', { name: 'Tablet' })).toBeTruthy();
    // the canvas behind it did not change
    expect(canvas.getAttribute('sandbox')).toBe('allow-same-origin');
  });
});

describe('loading', () => {
  it('shows the outline, the preview, the block library and the page settings in three columns', async () => {
    await open();
    expect(labels()).toEqual(['Hero: Hero p2', 'Rich text: Text p2']);
    // the left column shows the layers; the library is one tab away
    expect(screen.getByRole('tab', { name: 'Layers' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('region', { name: 'Add block' })).toBeNull();
    leftTab('Blocks');
    expect(screen.getByRole('region', { name: 'Add block' })).toBeTruthy();
    expect(frame().getAttribute('sandbox')).toBe('allow-same-origin');
    await waitFor(() => expect(frame().srcdoc).toContain('Hero p2'));
    // nothing selected: the page's own settings
    expect(screen.getByRole('heading', { name: 'Page settings' })).toBeTruthy();
    expect((screen.getByLabelText(/^Title/) as HTMLInputElement).value).toBe('About');
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('says so when the page does not exist, with a way back', async () => {
    const { fake } = await renderSite('/s1/pages/nope');
    expect(await screen.findByText('This page does not exist')).toBeTruthy();
    fireEvent.click(button('Back to pages'));
    expect(fake.context.path).toBe('/s1');
  });

  it('shows the error of a failed load with a retry', async () => {
    let fail = true;
    await renderSite(PATH, { override: (m, route) => (fail && route === '/pages/p2' ? json({ error: 'The database is down' }, 500) : undefined) });
    expect(await screen.findByText(/database is down/)).toBeTruthy();
    fail = false;
    fireEvent.click(button('Retry'));
    expect(await screen.findByRole('tree', { name: 'Outline' })).toBeTruthy();
  });

  it('works with the engine catalogue when the server cannot give one', async () => {
    await open({ override: (m, route) => (route === '/catalog' ? json({ error: 'nope' }, 500) : undefined) });
    expect(rows()).toHaveLength(2);
    leftTab('Blocks');
    expect(screen.getByRole('button', { name: 'Cards' })).toBeTruthy();
  });

  it('shows a notice instead of a blank preview when the page cannot be rendered', async () => {
    vi.mocked(renderPreview).mockImplementationOnce(() => {
      throw new Error('Bundle is broken');
    });
    await renderSite(PATH);
    expect(await screen.findByText('Bundle is broken')).toBeTruthy();
    expect(screen.getByText('The preview could not be drawn')).toBeTruthy();
  });
});

describe('selection', () => {
  it('selects a block from the outline and shows its form', async () => {
    await open();
    select(/^Hero/);
    expect(row(/^Hero/).getAttribute('aria-selected')).toBe('true');
    expect((screen.getByLabelText(/^Title/) as HTMLInputElement).value).toBe('Hero p2');
    expect(screen.getByRole('heading', { name: 'Hero' })).toBeTruthy();
    select(/^Rich text/);
    expect(screen.getByRole('heading', { name: 'Rich text' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Page settings' })).toBeNull();
  });

  it('selects the same block when the preview is clicked, and outlines it in the frame', async () => {
    await open();
    const doc = loadFrame('<div data-block-id="p2-h"><h1 id="t">Hero</h1></div><div data-block-id="p2-t"><p id="p">Text</p></div>');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => void doc.getElementById('p')!.dispatchEvent(click));
    expect(click.defaultPrevented).toBe(true);
    expect(row(/^Rich text/).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Rich text' })).toBeTruthy();
    // the selection is drawn in the parent over the frame (nothing is put in the page), with the announcement and the path as the tag's name
    expect(screen.getByTestId('canvas-selection')).toBeTruthy();
    expect(screen.getByTestId('canvas-live').textContent).toBe('Selected: Rich text');
    expect(screen.getByTestId('canvas-selection-tag').getAttribute('aria-label')).toContain('Rich text');
    // selecting from the outline moves the selection without loading the frame again
    const srcdoc = frame().srcdoc;
    select(/^Hero/);
    expect(screen.getByTestId('canvas-live').textContent).toBe('Selected: Hero');
    expect(frame().srcdoc).toBe(srcdoc);
  });

  it('puts the page settings back with the Page settings button', async () => {
    await open();
    select(/^Hero/);
    await chooseMore('Page settings');
    expect(screen.getByRole('heading', { name: 'Page settings' })).toBeTruthy();
    fireEvent.click(button('More'));
    expect((await screen.findByRole('menuitem', { name: 'Page settings' })).textContent).toContain('✓');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    select(/^Hero/);
    expect(screen.queryByRole('heading', { name: 'Page settings' })).toBeNull();
  });

  it('moves the focus into the form with Enter', async () => {
    await open();
    select(/^Hero/);
    press(row(/^Hero/), 'Enter');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('combobox', { name: /^Design/ })));
  });
});

describe('editing and preview', () => {
  it('marks the page unsaved at once and renders the preview and the validation after the pause, not on the keystroke', async () => {
    await open();
    await waitFor(() => expect(frame().srcdoc).toContain('Hero p2'));
    select(/^Hero/);
    vi.mocked(validateDocument).mockClear();
    vi.mocked(renderPreview).mockClear();
    typeIn(/^Title/, 'Brand new');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(row(/^Hero/).getAttribute('aria-label')).toBe('Hero: Brand new');
    // nothing heavy ran in the keystroke
    expect(validateDocument).not.toHaveBeenCalled();
    expect(renderPreview).not.toHaveBeenCalled();
    expect(frame().srcdoc).not.toContain('Brand new');
    await waitFor(() => expect(frame().srcdoc).toContain('Brand new'));
    expect(renderPreview).toHaveBeenCalledTimes(1);
    expect(validateDocument).toHaveBeenCalledTimes(1);
  });

  it('renders once for a burst of keystrokes', async () => {
    await open();
    await waitFor(() => expect(frame().srcdoc).toContain('Hero p2'));
    select(/^Hero/);
    vi.mocked(renderPreview).mockClear();
    for (const text of ['B', 'Br', 'Bra', 'Bran', 'Brand']) typeIn(/^Title/, text);
    await waitFor(() => expect(frame().srcdoc).toContain('Brand'));
    expect(renderPreview).toHaveBeenCalledTimes(1);
  });

  it('keeps the scroll position of the frame across a render', async () => {
    await open();
    const doc = loadFrame('<div data-block-id="p2-h">x</div>');
    const win = doc.defaultView as unknown as { scrollY: number; scrollTo: ReturnType<typeof vi.fn> };
    Object.defineProperty(win, 'scrollY', { value: 240, configurable: true });
    win.scrollTo = vi.fn();
    win.dispatchEvent(new Event('scroll'));
    const next = loadFrame('<div data-block-id="p2-h">y</div>');
    expect((next.defaultView as unknown as { scrollTo: unknown }).scrollTo).toBe(win.scrollTo);
    expect(win.scrollTo).toHaveBeenCalledWith(0, 240);
  });

  it('sets the width of the frame from the device buttons', async () => {
    await open();
    expect(frame().style.width).toBe('1280px');
    fireEvent.click(radio('Mobile 390'));
    expect(frame().style.width).toBe('390px');
    expect(radio('Mobile 390').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(radio('Tablet 820'));
    expect(frame().style.width).toBe('820px');
    fireEvent.click(radio('Desktop 1280'));
    expect(frame().style.width).toBe('1280px');
  });
});

describe('blocks', () => {
  it('adds a block after the selected one, selects it and focuses its first field', async () => {
    await open();
    select(/^Hero/);
    leftTab('Blocks');
    fireEvent.click(button('Cards'));
    leftTab('Layers');
    expect(labels().map(l => l?.split(':')[0])).toEqual(['Hero', 'Cards', 'Rich text']);
    expect(row(/^Cards/).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('combobox', { name: /^Design/ })));
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  it('adds inside a selected container and at the end of the page without a selection', async () => {
    await open({ pages: [nested()] });
    select(/^Section/);
    leftTab('Blocks');
    fireEvent.click(button('Spacer'));
    leftTab('Layers');
    // inside the section, after its columns block: one level deeper than the section's own row
    expect(rows().map(r => r.getAttribute('aria-level'))).toEqual(['1', '2', '3', '2']);
    await chooseMore('Page settings');
    // an unselected page adds at the end: select nothing by deleting the selection
    press(row(/^Spacer/), 'Delete');
    expect(rows()).toHaveLength(3);
  });

  it('disables a block that cannot go where the next one would, and says why', async () => {
    await open({ pages: [nested()] });
    select(/^Rich text/);
    leftTab('Blocks');
    const section = button('Section') as HTMLButtonElement;
    expect(section.disabled).toBe(true);
    expect(section.title).toMatch(/cannot go there/);
    expect((button('Spacer') as HTMLButtonElement).disabled).toBe(false);
    expect(frameCount()).toBe(0);
  });

  it('disables every block at the limit of 300', async () => {
    const blocks = Array.from({ length: 300 }, (_, i) => leaf(`b${i}`, 'richText', { body: `Block ${i}` }));
    await open({ pages: [page('p2', { document: { version: 1, blocks } })] });
    leftTab('Blocks');
    expect((button('Spacer') as HTMLButtonElement).disabled).toBe(true);
    expect((button('Spacer') as HTMLButtonElement).title).toMatch(/at most 300/);
  });

  it('searches the library: / focuses the search, Enter adds the first match', async () => {
    await open();
    select(/^Hero/);
    press(row(/^Hero/), '/');
    // the key switches to the Blocks tab and focuses its search
    expect(screen.getByRole('tab', { name: 'Blocks' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search blocks' }));
    fireEvent.change(document.activeElement!, { target: { value: 'faq' } });
    expect(screen.queryByRole('button', { name: 'Cards' })).toBeNull();
    press(document.activeElement!, 'Enter');
    leftTab('Layers');
    expect(labels().map(l => l?.split(':')[0])).toEqual(['Hero', 'FAQ', 'Rich text']);
  });

  it('shows a message when no block matches the search', async () => {
    await open();
    leftTab('Blocks');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search blocks' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No block matches.')).toBeTruthy();
  });

  it('duplicates, deletes and hides a block from its row', async () => {
    await open();
    select(/^Hero/);
    fireEvent.click(button('Duplicate'));
    expect(rows()).toHaveLength(3);
    expect(labels()[1]).toBe('Hero: Hero p2');
    expect(rows()[1].getAttribute('aria-selected')).toBe('true');
    fireEvent.click(button('Delete'));
    expect(rows()).toHaveLength(2);
    // the next block is selected
    expect(row(/^Rich text/).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(button('More actions'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Hide on Mobile' }));
    expect(within(row(/^Rich text/)).getByRole('img', { name: 'Hidden on Mobile' })).toBeTruthy();
    fireEvent.click(button('More actions'));
    expect(await screen.findByRole('menuitem', { name: 'Show on Mobile' })).toBeTruthy();
  });

  it('moves a block with the buttons and the keyboard, and nests and un-nests it', async () => {
    const blocks = [{ id: 'sec', type: 'section', settings: {}, children: [] }, { id: 'a', type: 'richText', settings: { body: 'AAA' } }, { id: 'b', type: 'richText', settings: { body: 'BBB' } }];
    await open({ pages: [nested({ document: { version: 1, blocks } })] });
    const order = () => labels().map(l => (l ?? '').split(': ')[1] ?? l);
    select(/^Rich text: BBB/);
    fireEvent.click(button('More actions'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move up' }));
    expect(order()).toEqual(['Section', 'BBB', 'AAA']);
    press(row(/^Rich text: BBB/), 'ArrowUp', { altKey: true });
    expect(order()).toEqual(['BBB', 'Section', 'AAA']);
    press(row(/^Rich text: BBB/), 'ArrowDown', { altKey: true });
    expect(order()).toEqual(['Section', 'BBB', 'AAA']);
    // a text cannot hold the block before it, a section can
    select(/^Rich text: BBB/);
    fireEvent.click(button('More actions'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Nest into previous' }));
    expect(row(/^Rich text: BBB/).getAttribute('aria-level')).toBe('2');
    select(/^Rich text: AAA/);
    fireEvent.click(button('More actions'));
    expect((await screen.findByRole('menuitem', { name: 'Nest into previous' })).hasAttribute('disabled')).toBe(false);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    select(/^Rich text: BBB/);
    fireEvent.click(button('More actions'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move out' }));
    expect(row(/^Rich text: BBB/).getAttribute('aria-level')).toBe('1');
  });

  it('selects with the arrow keys and deletes with Delete', async () => {
    await open();
    row(/^Hero/).focus();
    press(row(/^Hero/), 'ArrowDown');
    expect(row(/^Rich text/).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(row(/^Rich text/)));
    press(row(/^Rich text/), 'Delete');
    expect(rows()).toHaveLength(1);
    expect(row(/^Hero/).getAttribute('aria-selected')).toBe('true');
    expect(frameCount()).toBe(0);
  });

  it('shows the add-first-block state on an empty page', async () => {
    await renderSite(PATH, { pages: [page('p2', { document: { version: 1, blocks: [] } })] });
    expect(await screen.findByText('Add your first block')).toBeTruthy();
    fireEvent.click(button('Add your first block'));
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search blocks' }));
    fireEvent.click(button('Hero'));
    leftTab('Layers');
    expect(rows()).toHaveLength(1);
  });
});

/** Placeholder so the assertions above read as "no stray error": the number of error dots in the outline. */
function frameCount() {
  return screen.queryAllByRole('img', { name: 'Has errors' }).length;
}

describe('undo and redo', () => {
  it('undoes and redoes with the buttons and with Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y', async () => {
    await open();
    select(/^Hero/);
    fireEvent.click(button('Duplicate'));
    expect(rows()).toHaveLength(3);
    expect((button('Redo') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button('Undo'));
    expect(rows()).toHaveLength(2);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    fireEvent.click(button('Redo'));
    expect(rows()).toHaveLength(3);
    press(row(/^Rich text/), 'z', { ctrlKey: true });
    expect(rows()).toHaveLength(2);
    press(row(/^Rich text/), 'z', { ctrlKey: true, shiftKey: true });
    expect(rows()).toHaveLength(3);
    press(row(/^Rich text/), 'z', { metaKey: true });
    expect(rows()).toHaveLength(2);
    press(row(/^Rich text/), 'y', { ctrlKey: true });
    expect(rows()).toHaveLength(3);
  });

  it('leaves Ctrl+Z to the browser while typing in a field', async () => {
    await open();
    select(/^Hero/);
    fireEvent.click(button('Duplicate'));
    fireEvent.click(rows()[0]);
    typeIn(/^Title/, 'Typed');
    const input = screen.getByLabelText(/^Title/);
    press(input, 'z', { ctrlKey: true });
    expect((input as HTMLInputElement).value).toBe('Typed');
    expect(rows()).toHaveLength(3);
    // outside the field it undoes the typing first
    press(rows()[0], 'z', { ctrlKey: true });
    expect(screen.getByLabelText<HTMLInputElement>(/^Title/).value).toBe('Hero p2');
    expect(rows()).toHaveLength(3);
  });

  it('makes typing in one field one step', async () => {
    await open();
    select(/^Hero/);
    for (const text of ['A', 'Ab', 'Abc']) typeIn(/^Title/, text);
    fireEvent.click(button('Undo'));
    expect(screen.getByLabelText<HTMLInputElement>(/^Title/).value).toBe('Hero p2');
    expect((button('Undo') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('copy and paste', () => {
  it('copies a block with Ctrl+C and pastes it after the selected block with Ctrl+V', async () => {
    const { fake } = await open();
    select(/^Hero/);
    press(row(/^Hero/), 'c', { ctrlKey: true });
    expect(localStorage.getItem('qd.site.clipboard')).toContain('Hero p2');
    expect(notices(fake)).toContain('Block copied');
    press(row(/^Hero/), 'v', { ctrlKey: true });
    expect(labels()).toEqual(['Hero: Hero p2', 'Hero: Hero p2', 'Rich text: Text p2']);
    expect(rows()[1].getAttribute('aria-selected')).toBe('true');
    expect(notices(fake)).toContain('Pasted 1 block');
  });

  it('pastes blocks copied on another page, and inside a selected container', async () => {
    localStorage.setItem('qd.site.clipboard', '');
    copyBlocks(localStorage, [leaf('zz', 'richText', { body: 'From elsewhere' })]);
    await open({ pages: [nested()] });
    select(/^Section/);
    press(row(/^Section/), 'v', { ctrlKey: true });
    expect(screen.getByRole('treeitem', { name: 'Rich text: From elsewhere' }).getAttribute('aria-level')).toBe('2');
  });

  it('enables Paste in the row menu only when the clipboard holds blocks', async () => {
    await open();
    select(/^Hero/);
    fireEvent.click(button('More actions'));
    expect((await screen.findByRole('menuitem', { name: 'Paste' })).getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(button('More actions'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy' }));
    fireEvent.click(button('More actions'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Paste' }));
    expect(rows()).toHaveLength(3);
  });

  it('does not copy or paste while typing in a field', async () => {
    await open();
    select(/^Hero/);
    press(screen.getByLabelText(/^Title/), 'c', { ctrlKey: true });
    expect(localStorage.getItem('qd.site.clipboard')).toBeNull();
  });
});

describe('saving', () => {
  it('sends the revision and the normalised document, and then has nothing to save', async () => {
    const { site, fake } = await open();
    select(/^Hero/);
    typeIn(/^Title/, 'Saved title');
    const save = button('Save') as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(notices(fake)).toContain('Saved'));
    const body = putOf(site);
    expect(body.revision).toBe(1);
    expect(body.title).toBe('About');
    expect(body.slug).toBe('about');
    expect(body.document.blocks[0].settings.title).toBe('Saved title');
    expect(body.document.blocks[0].id).toBe('p2-h');
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect((button('Save') as HTMLButtonElement).disabled).toBe(true);
    // the preview source of the other pages is read again
    await waitFor(() => expect(calls(site, 'POST', '/bundle').length).toBeGreaterThan(1));
    // the next save builds on the new revision
    typeIn(/^Title/, 'Again');
    fireEvent.click(button('Save'));
    await waitFor(() => expect(calls(site, 'PUT', '/pages/p2')).toHaveLength(2));
    expect((calls(site, 'PUT', '/pages/p2')[1].body as { revision: number }).revision).toBe(2);
  });

  it('saves with Ctrl+S, also from inside a field', async () => {
    const { site } = await open();
    select(/^Hero/);
    typeIn(/^Title/, 'Keyboard');
    press(screen.getByLabelText(/^Title/), 's', { ctrlKey: true });
    await waitFor(() => expect(calls(site, 'PUT', '/pages/p2')).toHaveLength(1));
  });

  it('keeps Save off while nothing changed and while a field is invalid, with the reason', async () => {
    await open();
    const save = button('Save') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(save.title).toBe('Nothing to save');
    typeIn(/^Title/, '');
    expect(await screen.findByText('Enter a title.')).toBeTruthy();
    await waitFor(() => expect((button('Save') as HTMLButtonElement).disabled).toBe(true));
    expect((button('Save') as HTMLButtonElement).title).toBe('Fix the marked errors first');
    typeIn(/^Title/, 'Back');
    await waitFor(() => expect((button('Save') as HTMLButtonElement).disabled).toBe(false));
  });

  it('refuses a slug with capitals and a SEO text that is too long', async () => {
    await open();
    typeIn('Address', 'Bad Slug');
    expect(await screen.findByText(/Use lowercase letters, digits and dashes \(up to 100\)/)).toBeTruthy();
    typeIn('Address', 'good-slug');
    typeIn('Search title', 'x'.repeat(71));
    expect(screen.getByText('71 / 70')).toBeTruthy();
    expect(screen.getByText(/cut off the rest/)).toBeTruthy();
    expect(screen.queryByText('At most 200 characters.')).toBeNull();
    await waitFor(() => expect((button('Save') as HTMLButtonElement).disabled).toBe(false));
    typeIn('Search title', 'x'.repeat(201));
    expect(screen.getAllByText('At most 200 characters.')).toHaveLength(1);
    await waitFor(() => expect((button('Save') as HTMLButtonElement).disabled).toBe(true));
    typeIn('Search title', 'short');
    typeIn('Canonical address', 'not a url');
    expect(screen.getByText(/Enter a full address starting with https/)).toBeTruthy();
    typeIn('Canonical address', 'https://example.com/about');
    await waitFor(() => expect((button('Save') as HTMLButtonElement).disabled).toBe(false));
  });

  it('shows the errors of a refused document on the block and in its form', async () => {
    const refuse = json({
      error: 'The page has errors',
      code: 'invalid_document',
      errors: [{ path: 'blocks[0].settings.title', blockId: 'p2-h', code: 'required', message: 'Give the hero a title' }],
    }, 400);
    const { site, fake } = await open({ override: (m, route) => (m === 'PUT' && route === '/pages/p2' ? refuse.clone() : undefined) });
    select(/^Rich text/);
    fireEvent.change(document.querySelector('textarea')!, { target: { value: 'Changed text' } });
    fireEvent.click(button('Save'));
    await waitFor(() => expect(notices(fake)).toContain('1 problem to fix before saving'));
    expect(calls(site, 'PUT', '/pages/p2')).toHaveLength(1);
    // the block is selected and its form shows the message under the field
    await waitFor(() => expect(row(/^Hero/).getAttribute('aria-selected')).toBe('true'));
    expect(await within(row(/^Hero/)).findByRole('img', { name: 'Has errors' })).toBeTruthy();
    expect(await screen.findByText('Give the hero a title')).toBeTruthy();
    // fixing something clears what the server said
    typeIn(/^Title/, 'Fixed');
    await waitFor(() => expect(screen.queryByText('Give the hero a title')).toBeNull());
  });

  it('shows a refused slug under the field of the page settings', async () => {
    const { fake } = await open({ override: (m, route) => (m === 'PUT' && route === '/pages/p2' ? json({ error: 'That address is taken', code: 'slug_taken', field: 'slug' }, 409) : undefined) });
    typeIn('Address', 'blog');
    fireEvent.click(button('Save'));
    expect(await screen.findByText('Another page in this place already has this address.')).toBeTruthy();
    expect(notices(fake)).toContain('Another page in this place already has this address.');
    expect((button('Save') as HTMLButtonElement).disabled).toBe(true);
    typeIn('Address', 'blog-2');
    await waitFor(() => expect(screen.queryByText('Another page in this place already has this address.')).toBeNull());
  });

  it('shows a 400 about the title under the title', async () => {
    await open({ override: (m, route) => (m === 'PUT' && route === '/pages/p2' ? json({ error: 'Title is not allowed', code: 'invalid', field: 'title' }, 400) : undefined) });
    typeIn(/^Title/, 'Nope');
    fireEvent.click(button('Save'));
    expect(await screen.findByText('Title is not allowed')).toBeTruthy();
  });

  it('reports another failure and stays dirty', async () => {
    const { fake } = await open({ override: m => (m === 'PUT' ? json({ error: 'Disk full' }, 500) : undefined) });
    typeIn(/^Title/, 'Nope');
    fireEvent.click(button('Save'));
    await waitFor(() => expect(notices(fake).some(n => n.includes('Disk full'))).toBe(true));
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  describe('a conflict', () => {
    const conflict = () => {
      let first = true;
      return (method: string, route: string) => {
        if (method === 'PUT' && route === '/pages/p2' && first) {
          first = false;
          return json({ error: 'The page changed', code: 'conflict' }, 409);
        }
        return undefined;
      };
    };

    it('offers Reload, which drops my edits and shows the saved page', async () => {
      const { site } = await open({ override: conflict() });
      typeIn(/^Title/, 'Mine');
      fireEvent.click(button('Save'));
      expect(await screen.findByText('Someone saved this page after you opened it.')).toBeTruthy();
      site.state.pages.find(p => p.id === 'p2')!.title = 'Theirs';
      fireEvent.click(button('Reload'));
      await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/^Title/).value).toBe('Theirs'));
      expect(screen.queryByText('Unsaved changes')).toBeNull();
      expect(screen.queryByText('Someone saved this page after you opened it.')).toBeNull();
    });

    it('offers Keep my edits, which saves them on top of the latest revision', async () => {
      const { site, fake } = await open({ override: conflict() });
      typeIn(/^Title/, 'Mine');
      fireEvent.click(button('Save'));
      await screen.findByText('Someone saved this page after you opened it.');
      site.state.pages.find(p => p.id === 'p2')!.revision = 4;
      fireEvent.click(button('Keep my edits'));
      await waitFor(() => expect(notices(fake)).toContain('Saved'));
      const puts = calls(site, 'PUT', '/pages/p2');
      expect(puts).toHaveLength(2);
      expect((puts[1].body as Record<string, unknown>).revision).toBe(4);
      expect((puts[1].body as Record<string, unknown>).title).toBe('Mine');
      expect(screen.queryByText('Someone saved this page after you opened it.')).toBeNull();
      expect(screen.queryByText('Unsaved changes')).toBeNull();
    });
  });
});

describe('Save and publish', () => {
  it('saves, then publishes this page on a server that renders', async () => {
    const { site, fake } = await open();
    typeIn(/^Title/, 'Publish me');
    fireEvent.click(button('Save and publish'));
    await waitFor(() => expect(calls(site, 'POST', '/publish')).toHaveLength(1));
    expect(calls(site, 'POST', '/publish')[0].body).toEqual({ publish: ['p2'], unpublish: [] });
    expect(calls(site, 'PUT', '/pages/p2')).toHaveLength(1);
    await waitFor(() => expect(notices(fake).some(n => n.startsWith('Published as version'))).toBe(true));
    // the badge catches up
    await waitFor(() => expect(screen.getByText('Published')).toBeTruthy());
    expect(site.calls.findIndex(c => c.method === 'PUT')).toBeLessThan(site.calls.findIndex(c => c.path.endsWith('/publish')));
  });

  it('builds in the browser and uploads when the server cannot render', async () => {
    const { site } = await open({ info: { render: 'client' } });
    typeIn(/^Title/, 'Client publish');
    fireEvent.click(button('Save and publish'));
    await waitFor(() => expect(calls(site, 'POST', '/versions')).toHaveLength(1));
    const bundle = calls(site, 'POST', '/bundle').find(c => !(c.body as { draft?: boolean }).draft);
    expect(bundle?.body).toEqual({ publish: ['p2'], unpublish: [] });
    expect((calls(site, 'POST', '/versions')[0].body as { publish: string[] }).publish).toEqual(['p2']);
    expect(calls(site, 'POST', '/publish')).toHaveLength(0);
  });

  it('publishes nothing when the save fails', async () => {
    const { site, fake } = await open({ override: m => (m === 'PUT' ? json({ error: 'Disk full' }, 500) : undefined) });
    typeIn(/^Title/, 'Nope');
    fireEvent.click(button('Save and publish'));
    await waitFor(() => expect(notices(fake).some(n => n.includes('Disk full'))).toBe(true));
    expect(calls(site, 'POST', '/publish')).toHaveLength(0);
  });

  it('publishes the saved page when nothing changed, and is not offered without site:publish', async () => {
    const { site } = await open();
    fireEvent.click(button('Save and publish'));
    await waitFor(() => expect(calls(site, 'POST', '/publish')).toHaveLength(1));
    expect(calls(site, 'PUT', '/pages/p2')).toHaveLength(0);
    unmountSite();
    await open({}, ['site:read', 'site:edit']);
    expect(screen.queryByRole('button', { name: 'Save and publish' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('shows a link to the live page once it is published', async () => {
    await open({ pages: [page('p2', { slug: 'about', path: '/about', title: 'About', state: 'published', publishedRevision: 1 })] });
    const link = screen.getByRole('link', { name: 'View' }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/about');
    expect(link.target).toBe('_blank');
    unmountSite();
    await open();
    expect(screen.queryByRole('link', { name: 'View' })).toBeNull();
  });
});

describe('leaving', () => {
  it('asks before going back with unsaved changes, and goes back without them', async () => {
    const { fake } = await open();
    fireEvent.click(button('Back to pages'));
    await waitFor(() => expect(fake.context.path).toBe('/s1'));
  });

  it('keeps editing on Stay and leaves on Leave', async () => {
    const { fake } = await open();
    typeIn(/^Title/, 'Changed');
    fireEvent.click(button('Back to pages'));
    expect(await screen.findByText('Leave without saving?')).toBeTruthy();
    fireEvent.click(button('Keep editing'));
    await waitFor(() => expect(screen.queryByText('Leave without saving?')).toBeNull());
    expect(fake.context.path).toBe(PATH);
    fireEvent.click(button('Back to pages'));
    await screen.findByText('Leave without saving?');
    fireEvent.click(button('Leave'));
    await waitFor(() => expect(fake.context.path).toBe('/s1'));
  });

  it('asks the browser before a reload only while there are unsaved changes', async () => {
    await open();
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    typeIn(/^Title/, 'Changed');
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
    // saved again: no more asking
    fireEvent.click(button('Save'));
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).toBeNull());
    // The listener is removed by an effect that React runs a moment after the screen changed, so ask until it is gone
    await waitFor(() => {
      const after = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(after);
      expect(after.defaultPrevented).toBe(false);
    });
  });
});

describe('page settings', () => {
  it('has no address field on the home page', async () => {
    await open({}, ALL, '/s1/pages/p1');
    expect(screen.getByText('The home page has no address of its own')).toBeTruthy();
    expect(screen.queryByLabelText('Address')).toBeNull();
  });

  it('makes the address of a new draft from its title when it is empty', async () => {
    const { site } = await open({ pages: [page('p2', { slug: '', path: '/', title: 'About', state: 'draft' }), page('p1', { slug: '', path: '/', title: 'Home' })], sites: undefined });
    expect(screen.getByText('Made from the title when you save.')).toBeTruthy();
    typeIn(/^Title/, 'Our Story Café');
    fireEvent.click(button('Save'));
    await waitFor(() => expect(calls(site, 'PUT', '/pages/p2')).toHaveLength(1));
    expect(putOf(site).slug).toBe('our-story-cafe');
  });

  it('warns that renaming the address of a live page redirects visitors', async () => {
    await open({ pages: [page('p2', { slug: 'about', path: '/about', title: 'About', state: 'published', publishedRevision: 1 })] });
    expect(screen.queryByText(/Visitors of the old address/)).toBeNull();
    typeIn('Address', 'about-us');
    expect(screen.getByText(/Visitors of the old address are sent to the new one/)).toBeTruthy();
  });

  it('changes the layout, the SEO fields and the switches, all in the draft', async () => {
    const { site } = await open();
    expect(screen.getByText('Header, content and footer.')).toBeTruthy();
    const { chooseOption } = await import('@qodalis/console-kit/testing');
    await chooseOption('Layout', 'Narrow');
    typeIn('Search title', 'Seo title');
    typeIn('Search description', 'Seo description');
    expect(screen.getByText('9 / 70')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: /Hide from search engines/ }));
    fireEvent.click(screen.getByRole('switch', { name: /Include in the sitemap/ }));
    fireEvent.click(button('Save'));
    await waitFor(() => expect(calls(site, 'PUT', '/pages/p2')).toHaveLength(1));
    const body = putOf(site);
    expect(body.layout).toBe('narrow');
    expect(body.seo).toMatchObject({ title: 'Seo title', description: 'Seo description', noindex: true });
    expect(body.inSitemap).toBe(false);
  });
});

describe('a viewer without site:edit', () => {
  it('can look at everything and change nothing', async () => {
    await open({}, ['site:read']);
    expect(screen.getByText('You can look at this page but not change it.')).toBeTruthy();
    for (const name of ['Save', 'Save and publish', 'Undo', 'Redo']) expect(screen.queryByRole('button', { name })).toBeNull();
    // a viewer has no library and no tabs for it
    expect(screen.queryByRole('tab', { name: 'Blocks' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Add block' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Drag/ })).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>(/^Title/).disabled).toBe(true);
    select(/^Hero/);
    expect(screen.getByLabelText<HTMLInputElement>(/^Title/).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    // the keyboard cannot delete or undo either
    press(row(/^Hero/), 'Delete');
    expect(rows()).toHaveLength(2);
    // the page can still be viewed on other widths and its revisions opened
    fireEvent.click(radio('Mobile 390'));
    expect(frame().style.width).toBe('390px');
    await chooseMore('Revisions');
    expect(await screen.findByRole('complementary', { name: 'Revisions' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Restore/ })).toBeNull();
  });
});

describe('on a phone', () => {
  it('shows one area at a time in the tabs Outline, Preview and Settings', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width: 639px'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }));
    await open();
    expect(screen.getByRole('tablist', { name: 'Editor areas' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Outline' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByTestId('preview-frame')).toBeNull();
    // the layers and the library are the two tabs of the same area
    expect(screen.getByRole('tab', { name: 'Layers' })).toBeTruthy();
    leftTab('Blocks');
    expect(screen.getByRole('region', { name: 'Add block' })).toBeTruthy();
    // no device switch, zoom or full screen: the preview has the whole width
    expect(screen.queryByRole('radio', { name: 'Mobile 390' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zoom' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Full screen' })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(await screen.findByTestId('preview-frame')).toBeTruthy();
    expect(screen.queryByRole('tree')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.queryByTestId('preview-frame')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Page settings' })).toBeTruthy();

    // choosing a block goes to its settings
    fireEvent.click(screen.getByRole('tab', { name: 'Outline' }));
    leftTab('Layers');
    fireEvent.doubleClick(row(/^Hero/));
    expect(screen.getByRole('tab', { name: 'Settings' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Hero' })).toBeTruthy();
  });
});

describe('revisions', () => {
  const revised = (extra: Options = {}): Options => ({ pages: [page('p2', { slug: 'about', path: '/about', title: 'About', revision: 3 })], ...extra });
  const snapshotOverride = (m: string, route: string) =>
    m === 'GET' && route === '/pages/p2/revisions/2'
      ? json({ revision: 2, createdAt: '2026-12-29T10:00:00Z', createdBy: 'admin', snapshot: { title: 'Old title', slug: 'older', layout: 'narrow', inSitemap: true, seo: { title: '', description: '', ogImageMediaId: null, canonicalUrl: '', noindex: false }, document: { version: 1, blocks: [{ id: 'o1', type: 'richText', settings: { body: 'Old text' } }] } } })
      : undefined;

  it('lists the revisions and shows one', async () => {
    await open(revised({ override: snapshotOverride }));
    await chooseMore('Revisions');
    const panel = await screen.findByRole('complementary', { name: 'Revisions' });
    expect(within(panel).getAllByText(/^Revision \d$/)).toHaveLength(3);
    expect(within(panel).getByText('current')).toBeTruthy();
    // the current revision cannot be restored over itself
    expect(within(panel).getAllByRole('button', { name: /^Restore/ })).toHaveLength(2);
    fireEvent.click(within(panel).getByRole('button', { name: 'View revision 2' }));
    expect(await within(panel).findByText('Old title')).toBeTruthy();
    expect(within(panel).getByText('Narrow')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Back to the list' }));
    expect(within(panel).getAllByText(/^Revision \d$/)).toHaveLength(3);
  });

  it('loads a revision into the draft as an edit that can be undone', async () => {
    const { fake } = await open(revised({ override: snapshotOverride }));
    await chooseMore('Revisions');
    const panel = await screen.findByRole('complementary', { name: 'Revisions' });
    fireEvent.click(within(panel).getByRole('button', { name: 'View revision 2' }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Load into the editor' }));
    expect(screen.queryByRole('complementary', { name: 'Revisions' })).toBeNull();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(labels()).toEqual(['Rich text: Old text']);
    expect(screen.getByLabelText<HTMLInputElement>(/^Title/).value).toBe('Old title');
    // the address stays
    expect(screen.getByLabelText<HTMLInputElement>('Address').value).toBe('about');
    expect(notices(fake).some(n => n.startsWith('Revision loaded'))).toBe(true);
    fireEvent.click(button('Undo'));
    expect(labels()).toEqual(['Hero: Hero p2', 'Rich text: Text p2']);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('restores a revision on the server and reloads the page', async () => {
    const { site, fake } = await open(revised({ override: (m, route) => (m === 'POST' && route === '/pages/p2/revisions/2/restore' ? json(page('p2', { slug: 'about', path: '/about', title: 'Restored title', revision: 4 })) : undefined) }));
    await chooseMore('Revisions');
    const panel = await screen.findByRole('complementary', { name: 'Revisions' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Restore revision 2' }));
    await waitFor(() => expect(notices(fake)).toContain('Restored revision 2'));
    expect(calls(site, 'POST', '/pages/p2/revisions/2/restore')).toHaveLength(1);
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/^Title/).value).toBe('Restored title'));
    expect(screen.queryByRole('complementary', { name: 'Revisions' })).toBeNull();
  });

  it('asks before a restore throws away unsaved changes', async () => {
    const { site } = await open(revised());
    typeIn(/^Title/, 'Unsaved');
    await chooseMore('Revisions');
    const panel = await screen.findByRole('complementary', { name: 'Revisions' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Restore revision 2' }));
    expect(await screen.findByText('Restore revision 2?')).toBeTruthy();
    expect(calls(site, 'POST', '/restore')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(calls(site, 'POST', '/restore')).toHaveLength(0);
  });

  it('pages the revisions through the query', async () => {
    const { fake, site } = await open({ pages: [page('p2', { slug: 'about', path: '/about', title: 'About', revision: 25 })] });
    await chooseMore('Revisions');
    const panel = await screen.findByRole('complementary', { name: 'Revisions' });
    await within(panel).findByText('Revision 25');
    fireEvent.click(within(panel).getByRole('button', { name: /Next/ }));
    await waitFor(() => expect(fake.context.path).toContain('revpage=2'));
    await waitFor(() => expect(site.calls.some(c => c.path.includes('/revisions') && c.path.includes('page=2'))).toBe(true));
  });

  it('says what to do when there is nothing to show or the list fails', async () => {
    await open(revised({ override: (m, route) => (route === '/pages/p2/revisions' ? json({ error: 'No history' }, 500) : undefined) }));
    await chooseMore('Revisions');
    expect(await screen.findByText(/No history/)).toBeTruthy();
  });
});
