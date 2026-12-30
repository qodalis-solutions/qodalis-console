// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ALL, renderSite, unmountSite } from './test/mount';
import { page, type Options } from './test/server';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  unmountSite();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.style.overflow = '';
  sessionStorage.clear();
});

const PATH = '/s1/pages/p2';
const open = async (options: Options = {}, permissions = ALL) => {
  const ctx = await renderSite(PATH, options, permissions);
  await screen.findByRole('tree', { name: 'Outline' });
  return ctx;
};
const rows = () => screen.queryAllByRole('treeitem');
const row = (name: RegExp | string) => screen.getByRole('treeitem', { name });
const select = (name: RegExp | string) => fireEvent.click(row(name));
const frame = () => screen.getByTestId('preview-frame') as HTMLIFrameElement;
const button = (name: RegExp | string) => screen.getByRole('button', { name });
const chooseZoom = async (name: string) => {
  fireEvent.click(button('Zoom'));
  fireEvent.click(await screen.findByRole('menuitem', { name }));
};
const chooseMore = async (name: string) => {
  fireEvent.click(button('More'));
  fireEvent.click(await screen.findByRole('menuitem', { name }));
};
const tab = (name: string) => screen.getByRole('tab', { name });
const radio = (name: string) => screen.getByRole('radio', { name });
const press = (el: Element, key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(el, { key, ...init });
const root = () => screen.getByTestId('editor-root');
const phoneMedia = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width: 639px'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }));

/** section sec holding a columns block col holding a text txt, then a text after. */
const nested = () =>
  page('p2', {
    slug: 'about',
    path: '/about',
    title: 'About',
    document: {
      version: 1,
      blocks: [
        { id: 'sec', type: 'section', settings: {}, children: [{ id: 'col', type: 'columns', settings: {}, children: [{ id: 'txt', type: 'richText', settings: { body: 'Deep text' } }] }] },
        { id: 'after', type: 'richText', settings: { body: 'After' } },
      ],
    },
  });

type Rects = Record<string, { left: number; top: number; width: number; height: number }>;
/** Fills the frame's own document (a srcdoc is not loaded in jsdom), gives its blocks fixed rectangles and the frame a place on screen, then fires `load`. */
function loadFrame(html: string, rects: Rects = {}) {
  const f = frame();
  f.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }) as DOMRect;
  const doc = f.contentDocument!;
  doc.body.innerHTML = html;
  doc.querySelectorAll('[data-block-id]').forEach(el => {
    const r = rects[el.getAttribute('data-block-id')!];
    if (r) el.getBoundingClientRect = () => ({ ...r, right: r.left + r.width, bottom: r.top + r.height }) as DOMRect;
  });
  fireEvent.load(f);
  return doc;
}
const moveIn = (doc: Document, id: string) =>
  act(() => void doc.querySelector(`[data-block-id="${id}"]`)!.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 10, clientY: 10 })));
const clickIn = (doc: Document, id: string) => act(() => void doc.querySelector(`[data-block-id="${id}"]`)!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));

describe('the left column', () => {
  it('has the tabs Layers and Blocks with one tab stop, and the arrow keys change the tab', async () => {
    await open();
    expect(screen.getByRole('tablist', { name: 'Layers and blocks' })).toBeTruthy();
    expect(tab('Layers').getAttribute('aria-selected')).toBe('true');
    expect(tab('Layers').tabIndex).toBe(0);
    expect(tab('Blocks').tabIndex).toBe(-1);
    expect(screen.getByRole('tabpanel', { name: 'Layers' })).toBeTruthy();
    tab('Layers').focus();
    press(tab('Layers'), 'ArrowRight');
    expect(tab('Blocks').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel', { name: 'Blocks' })).toBeTruthy();
    // the other tab is not on screen, and not in the reading order
    expect(screen.queryByRole('tree')).toBeNull();
    expect(screen.getByRole('region', { name: 'Add block' })).toBeTruthy();
    press(tab('Blocks'), 'ArrowLeft');
    expect(screen.getByRole('tree', { name: 'Outline' })).toBeTruthy();
  });

  it('keeps the search text and the tree when the tab changes', async () => {
    await open();
    fireEvent.click(tab('Blocks'));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search blocks' }), { target: { value: 'faq' } });
    fireEvent.click(tab('Layers'));
    select(/^Rich text/);
    fireEvent.click(tab('Blocks'));
    expect((screen.getByRole('searchbox', { name: 'Search blocks' }) as HTMLInputElement).value).toBe('faq');
    fireEvent.click(tab('Layers'));
    expect(row(/^Rich text/).getAttribute('aria-selected')).toBe('true');
  });

  it('switches to Blocks and focuses the search on / from the tree, the canvas and the form, but not while typing', async () => {
    await open();
    select(/^Hero/);
    press(row(/^Hero/), '/');
    expect(tab('Blocks').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search blocks' }));
    // from the canvas
    fireEvent.click(tab('Layers'));
    press(screen.getByRole('group', { name: 'Page canvas' }), '/');
    expect(tab('Blocks').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search blocks' }));
    // typing a slash in a field is a slash
    fireEvent.click(tab('Layers'));
    press(screen.getByLabelText(/^Title/), '/');
    expect(tab('Layers').getAttribute('aria-selected')).toBe('true');
  });

  it('opens Blocks with the search focused from "Add inside" and from the empty state', async () => {
    await open({ pages: [nested()] });
    select(/^Section/);
    fireEvent.click(button('More actions'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add block inside' }));
    expect(tab('Blocks').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search blocks' }));
  });

  it('gives a viewer the layers alone, without tabs', async () => {
    await open({}, ['site:read']);
    expect(screen.queryByRole('tablist', { name: 'Layers and blocks' })).toBeNull();
    expect(screen.getByRole('tree', { name: 'Outline' })).toBeTruthy();
  });
});

describe('the layers', () => {
  it('folds and unfolds a container, and keeps the fold while the page is open', async () => {
    await open({ pages: [nested()] });
    expect(rows()).toHaveLength(4);
    fireEvent.click(button('Collapse Section'));
    expect(rows().map(r => r.getAttribute('data-row-id'))).toEqual(['sec', 'after']);
    expect(row(/^Section/).getAttribute('aria-expanded')).toBe('false');
    // another block, another tab: the fold stays
    select(/^Rich text/);
    fireEvent.click(tab('Blocks'));
    fireEvent.click(tab('Layers'));
    expect(rows()).toHaveLength(2);
    fireEvent.click(button('Expand Section'));
    expect(rows()).toHaveLength(4);
  });

  it('opens the folds around a block that is selected in the page', async () => {
    await open({ pages: [nested()] });
    fireEvent.click(button('Collapse Section'));
    expect(rows()).toHaveLength(2);
    const doc = loadFrame('<div data-block-id="sec"><div data-block-id="col"><p data-block-id="txt">Deep text</p></div></div><p data-block-id="after">After</p>');
    clickIn(doc, 'txt');
    expect(rows().map(r => r.getAttribute('data-row-id'))).toEqual(['sec', 'col', 'txt', 'after']);
    expect(row(/^Rich text: Deep/).getAttribute('aria-selected')).toBe('true');
    expect(row(/^Section/).getAttribute('aria-expanded')).toBe('true');
  });

  it('opens the fold of a container a new block goes into', async () => {
    await open({ pages: [nested()] });
    select(/^Section/);
    fireEvent.click(button('Collapse Section'));
    expect(rows()).toHaveLength(2);
    fireEvent.click(tab('Blocks'));
    fireEvent.click(button('Spacer'));
    fireEvent.click(tab('Layers'));
    expect(rows()).toHaveLength(5);
    expect(row(/^Spacer/).getAttribute('aria-selected')).toBe('true');
  });

  it('hides a block on the device chosen in the top bar with the eye, and shows it again', async () => {
    await open();
    expect(button('Hide Hero on Desktop')).toBeTruthy();
    fireEvent.click(radio('Tablet 820'));
    fireEvent.click(button('Hide Hero on Tablet'));
    expect(within(row(/^Hero/)).getByRole('img', { name: 'Hidden on Tablet' })).toBeTruthy();
    expect(button('Show Hero on Tablet')).toBeTruthy();
    // the block is still shown on the other widths
    expect(button('Hide Rich text on Tablet')).toBeTruthy();
    fireEvent.click(radio('Mobile 390'));
    expect(button('Hide Hero on Mobile')).toBeTruthy();
    fireEvent.click(radio('Tablet 820'));
    fireEvent.click(button('Show Hero on Tablet'));
    expect(within(row(/^Hero/)).queryByRole('img', { name: /^Hidden on/ })).toBeNull();
    // one undo step per toggle
    fireEvent.click(button('Undo'));
    expect(within(row(/^Hero/)).getByRole('img', { name: 'Hidden on Tablet' })).toBeTruthy();
  });

  it('shows the hover outline on the canvas for the row the pointer is on, and the row for the block the pointer is on in the page', async () => {
    await open();
    const doc = loadFrame('<div data-block-id="p2-h">Hero</div><div data-block-id="p2-t">Text</div>', { 'p2-h': { left: 0, top: 0, width: 800, height: 100 }, 'p2-t': { left: 0, top: 100, width: 800, height: 80 } });
    expect(screen.queryByTestId('canvas-hover')).toBeNull();
    fireEvent.mouseEnter(row(/^Rich text/));
    expect(screen.getByTestId('canvas-hover').style.top).toBe('100px');
    expect(screen.getByTestId('canvas-hover-chip').textContent).toBe('Rich text');
    fireEvent.mouseLeave(row(/^Rich text/));
    expect(screen.queryByTestId('canvas-hover')).toBeNull();
    // the other way
    expect(row(/^Hero/).getAttribute('data-hovered')).toBeNull();
    moveIn(doc, 'p2-h');
    expect(row(/^Hero/).getAttribute('data-hovered')).toBe('true');
    expect(row(/^Rich text/).getAttribute('data-hovered')).toBeNull();
  });
});

describe('the right panel', () => {
  it('shows the page settings without tabs while no block is selected', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'Page settings' })).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Block settings' })).toBeNull();
  });

  it('shows Content, Style and Advanced for a selected block, on Content first', async () => {
    await open();
    select(/^Hero/);
    expect(within(screen.getByRole('tablist', { name: 'Block settings' })).getAllByRole('tab').map(t => t.textContent)).toEqual(['Content', 'Style', 'Advanced']);
    expect(tab('Content').getAttribute('aria-selected')).toBe('true');
    const panel = screen.getByRole('tabpanel', { name: 'Content' });
    expect(within(panel).getByLabelText(/^Title/)).toBeTruthy();
    expect(within(screen.getByTestId('right-header')).getByRole('heading', { name: 'Hero' })).toBeTruthy();
    expect(within(panel).queryByRole('heading', { name: 'Hero' })).toBeNull();
  });

  it('has a sticky header (icon tile, name, type) above a segmented control, in a panel that scrolls', async () => {
    await open();
    select(/^Hero/);
    const header = screen.getByTestId('right-header');
    expect(header.className).toContain('sticky');
    expect(header.className).toContain('top-0');
    expect(header.className).toContain('bg-background');
    // the panel is the scrolling ancestor of the header, and the header is not inside the tab panel
    const scroller = screen.getByTestId('right-panel');
    expect(scroller.className).toContain('overflow-y-auto');
    expect(scroller.className).toContain('min-h-0');
    expect(scroller.contains(header)).toBe(true);
    expect(screen.getByRole('tabpanel', { name: 'Content' }).contains(header)).toBe(false);
    expect(header.closest('[class*="overflow-y-auto"]')).toBe(scroller);
    const tile = within(header).getByTestId('right-tile');
    expect(tile.className).toContain('bg-primary/10');
    expect(tile.querySelector('[data-icon]')).toBeTruthy();
    expect(within(header).getByTestId('right-subtitle').textContent).toBe('hero');
    const list = within(header).getByRole('tablist', { name: 'Block settings' });
    expect(list.className).toContain('grid');
    expect(list.className).toContain('w-full');
    expect(tab('Content').className).toContain('bg-primary');
    expect(tab('Content').className).toContain('text-on-primary');
    expect(tab('Style').className).not.toContain('bg-primary');
    expect(tab('Style').className).toContain('focus-visible:ring-2');
    fireEvent.click(tab('Style'));
    expect(tab('Style').className).toContain('bg-primary');
    expect(tab('Content').className).not.toContain('bg-primary');
    // it stays while the content changes
    expect(screen.getByTestId('right-header')).toBe(header);
  });

  it('names the page as "Page" with a doc tile and no tabs, and a quiet hint instead of a boxed notice', async () => {
    await open();
    const header = screen.getByTestId('right-header');
    expect(within(header).getByRole('heading', { name: 'Page settings' }).textContent).toContain('Page');
    expect(within(header).queryByRole('tablist')).toBeNull();
    expect(within(header).getByTestId('right-tile').querySelector('[data-icon]')).toBeNull();
    const hint = screen.getByTestId('select-hint');
    expect(hint.textContent).toBe('Select a block to edit it, or edit the page itself below.');
    expect(hint.className).not.toContain('border');
    expect(hint.className).not.toContain('bg-control');
    expect(screen.getByTestId('right-panel').className).toContain('overflow-y-auto');
  });

  it('lays the page form out on one rhythm, a hairline above the search section and none beside its heading', async () => {
    await open();
    const section = screen.getByTestId('page-seo');
    expect(section.tagName).toBe('SECTION');
    expect(section.className).toContain('border-t');
    expect(section.className).toContain('pt-4');
    expect(section.className).toContain('space-y-4');
    expect(section.querySelector('fieldset, legend')).toBeNull();
    const heading = within(section).getByRole('heading', { name: 'Search and sharing' });
    expect([...heading.parentElement!.children].filter(el => el !== heading && /border|flex-1|h-px/.test(el.className))).toHaveLength(0);
    expect(heading.closest('[role="group"]')).toBe(section);
    expect(section.parentElement!.className).toContain('space-y-4');
    // the sharing image has a visible label and a compact button
    const picker = within(section).getByRole('button', { name: 'Sharing image' });
    expect(picker.className).toContain('min-h-10');
    expect(within(section).getByText('Sharing image', { selector: 'label' })).toBeTruthy();
  });

  it('moves between the tabs with the arrow keys, Home and End, with one tab stop', async () => {
    await open();
    select(/^Hero/);
    expect([tab('Content'), tab('Style'), tab('Advanced')].map(t => t.tabIndex)).toEqual([0, -1, -1]);
    tab('Content').focus();
    press(tab('Content'), 'ArrowRight');
    expect(tab('Style').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('Style'));
    expect([tab('Content'), tab('Style'), tab('Advanced')].map(t => t.tabIndex)).toEqual([-1, 0, -1]);
    press(tab('Style'), 'End');
    expect(tab('Advanced').getAttribute('aria-selected')).toBe('true');
    press(tab('Advanced'), 'ArrowRight');
    expect(tab('Content').getAttribute('aria-selected')).toBe('true');
    press(tab('Content'), 'ArrowLeft');
    expect(tab('Advanced').getAttribute('aria-selected')).toBe('true');
    press(tab('Advanced'), 'Home');
    expect(tab('Content').getAttribute('aria-selected')).toBe('true');
  });

  it('has a Style tab with the block\'s style controls, named after the block, and it edits through the editor (one undo step, a dot on the device)', async () => {
    await open();
    select(/^Hero/);
    fireEvent.click(tab('Style'));
    const panel = screen.getByRole('tabpanel', { name: 'Style' });
    expect(within(screen.getByTestId('right-header')).getByRole('heading', { name: 'Hero' })).toBeTruthy();
    expect(panel.tabIndex).toBe(0);
    expect(screen.queryByTestId('device-dot-desktop')).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: /^Size/ }));
    const top = within(panel).getByRole('radiogroup', { name: 'Width' });
    fireEvent.click(within(top).getByRole('radio', { name: 'Wide' }));
    expect(within(top).getByRole('radio', { name: 'Wide' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('device-dot-desktop')).toBeTruthy();
    expect(screen.queryByTestId('device-dot-mobile')).toBeNull();
    // the mobile layer inherits it, greyed
    fireEvent.click(screen.getByRole('radio', { name: /^Mobile/ }));
    expect(within(screen.getByTestId('style-width')).getByText('Inherited from Desktop')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /^Desktop 1280/ }));
    fireEvent.click(button('Undo'));
    expect(screen.queryByTestId('device-dot-desktop')).toBeNull();
    select(/^Rich text/);
    expect(within(screen.getByTestId('right-header')).getByRole('heading', { name: 'Rich text' })).toBeTruthy();
  });

  it('hides a block per screen with the Style switch, and the eye in Layers agrees (style.<layer>.hidden)', async () => {
    await open();
    select(/^Hero/);
    fireEvent.click(tab('Style'));
    fireEvent.click(screen.getByRole('radio', { name: /^Mobile/ }));
    fireEvent.click(within(screen.getByRole('tabpanel', { name: 'Style' })).getByRole('button', { name: /^Visibility/ }));
    fireEvent.click(within(screen.getByRole('tabpanel', { name: 'Style' })).getByRole('switch', { name: 'Hidden on Mobile' }));
    expect(within(row(/^Hero/)).getByRole('img', { name: 'Hidden on Mobile' })).toBeTruthy();
    expect(button('Show Hero on Mobile')).toBeTruthy();
    fireEvent.click(button('Show Hero on Mobile'));
    expect(within(row(/^Hero/)).queryByRole('img', { name: /^Hidden on/ })).toBeNull();
    expect((within(screen.getByRole('tabpanel', { name: 'Style' })).getByRole('switch', { name: 'Hidden on Mobile' })).getAttribute('aria-checked')).toBe('false');
    // Advanced shows the same
    fireEvent.click(button('Hide Hero on Mobile'));
    fireEvent.click(tab('Advanced'));
    expect((screen.getByRole('checkbox', { name: 'Mobile' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Desktop' }) as HTMLInputElement).checked).toBe(false);
  });

  it('moves the anchor out of Content into Advanced, with the same control', async () => {
    const { site } = await open({ pages: [nested()] });
    select(/^Section/);
    expect(within(screen.getByRole('tabpanel', { name: 'Content' })).queryByLabelText(/^Anchor/)).toBeNull();
    fireEvent.click(tab('Advanced'));
    const panel = screen.getByRole('tabpanel', { name: 'Advanced' });
    const anchor = within(panel).getByLabelText(/^Anchor/) as HTMLInputElement;
    fireEvent.change(anchor, { target: { value: 'Not Valid' } });
    expect((await within(panel).findByRole('alert')).textContent).toContain('lowercase letters');
    fireEvent.change(anchor, { target: { value: 'team' } });
    expect(within(panel).queryByRole('alert')).toBeNull();
    fireEvent.click(button('Save'));
    await waitFor(() => expect(site.calls.some(c => c.method === 'PUT' && c.path.endsWith('/pages/p2'))).toBe(true));
    const body = site.calls.find(c => c.method === 'PUT' && c.path.endsWith('/pages/p2'))!.body as { document: { blocks: Array<{ settings: Record<string, unknown> }> } };
    expect(body.document.blocks[0].settings.anchor).toBe('team');
  });

  it('moves the visibility checkboxes into Advanced', async () => {
    await open();
    select(/^Hero/);
    expect(within(screen.getByRole('tabpanel', { name: 'Content' })).queryByRole('checkbox')).toBeNull();
    fireEvent.click(tab('Advanced'));
    const panel = screen.getByRole('tabpanel', { name: 'Advanced' });
    expect(within(panel).getByRole('heading', { name: 'Visibility' })).toBeTruthy();
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Mobile' }));
    expect(within(row(/^Hero/)).getByRole('img', { name: 'Hidden on Mobile' })).toBeTruthy();
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Desktop' }));
    expect(within(row(/^Hero/)).getByRole('img', { name: 'Hidden on Mobile, Desktop' })).toBeTruthy();
  });

  it('shows the block id and type in Advanced, read only', async () => {
    await open();
    select(/^Hero/);
    fireEvent.click(tab('Advanced'));
    expect(screen.getByTestId('block-id').textContent).toBe('p2-h');
    expect(screen.getByTestId('block-type').textContent).toBe('hero');
    expect(within(screen.getByTestId('advanced-tab')).queryAllByRole('textbox').filter(e => (e as HTMLInputElement).value === 'p2-h')).toHaveLength(0);
  });

  it('keeps the last tab when the selection changes, and for the rest of the session', async () => {
    await open();
    select(/^Hero/);
    fireEvent.click(tab('Advanced'));
    select(/^Rich text/);
    expect(tab('Advanced').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('block-id').textContent).toBe('p2-t');
    // the page settings in between do not forget it
    await chooseMore('Page settings');
    expect(screen.queryByRole('tablist', { name: 'Block settings' })).toBeNull();
    select(/^Hero/);
    expect(tab('Advanced').getAttribute('aria-selected')).toBe('true');
    expect(sessionStorage.getItem('site.editor.rightTab')).toBe('advanced');
    // another editor of the session starts on it
    unmountSite();
    await open();
    select(/^Hero/);
    expect(tab('Advanced').getAttribute('aria-selected')).toBe('true');
  });

  it('goes to the Content tab when a block is opened for editing, and puts the focus in it', async () => {
    await open();
    select(/^Hero/);
    fireEvent.click(tab('Style'));
    press(row(/^Rich text/), 'Enter');
    expect(tab('Content').getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(screen.getByRole('tabpanel', { name: 'Content' }).contains(document.activeElement)).toBe(true));
  });

  it('keeps the tabs in the Settings area of a phone', async () => {
    phoneMedia();
    await open();
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.queryByRole('tablist', { name: 'Block settings' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Outline' }));
    fireEvent.doubleClick(row(/^Hero/));
    expect(screen.getByRole('tab', { name: 'Settings' }).getAttribute('aria-selected')).toBe('true');
    const strip = screen.getByRole('tablist', { name: 'Block settings' });
    expect(within(strip).getAllByRole('tab')).toHaveLength(3);
    fireEvent.click(within(strip).getByRole('tab', { name: 'Advanced' }));
    expect(screen.getByTestId('block-type').textContent).toBe('hero');
  });
});

describe('the top bar', () => {
  it('has the device widths as a radio group with one tab stop and the arrow keys', async () => {
    await open();
    expect(screen.getByRole('radiogroup', { name: 'Preview width' })).toBeTruthy();
    expect(['Mobile 390', 'Tablet 820', 'Desktop 1280'].map(n => radio(n).getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
    expect(['Mobile 390', 'Tablet 820', 'Desktop 1280'].map(n => radio(n).tabIndex)).toEqual([-1, -1, 0]);
    radio('Desktop 1280').focus();
    press(radio('Desktop 1280'), 'ArrowRight');
    expect(radio('Mobile 390').getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(radio('Mobile 390'));
    expect(frame().style.width).toBe('390px');
    press(radio('Mobile 390'), 'ArrowRight');
    expect(radio('Tablet 820').getAttribute('aria-checked')).toBe('true');
    press(radio('Tablet 820'), 'ArrowLeft');
    expect(radio('Mobile 390').getAttribute('aria-checked')).toBe('true');
    press(radio('Mobile 390'), 'End');
    expect(radio('Desktop 1280').getAttribute('aria-checked')).toBe('true');
    press(radio('Desktop 1280'), 'Home');
    expect(radio('Mobile 390').getAttribute('aria-checked')).toBe('true');
  });

  it('scales the frame with a transform and keeps the device width as its layout width', async () => {
    await open();
    fireEvent.click(radio('Tablet 820'));
    expect(button('Zoom').textContent).toBe('100%');
    fireEvent.click(button('Zoom'));
    expect((await screen.findAllByRole('menuitem')).map(o => o.textContent?.replace('✓', ''))).toEqual(['50%', '75%', '100%', 'Fit']);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(frame().style.transform).toBe('');
    await chooseZoom('50%');
    expect(frame().style.width).toBe('820px');
    expect(frame().style.transform).toBe('scale(0.5)');
    expect(frame().style.transformOrigin).toBe('top left');
    expect(frame().dataset.scale).toBe('0.5');
    // the box that the page takes up is the scaled one, so the stage scrolls as far as the page goes
    expect(screen.getByTestId('preview-sizer').style.width).toBe('410px');
    await chooseZoom('75%');
    expect(screen.getByTestId('preview-sizer').style.width).toBe('615px');
    await chooseZoom('100%');
    expect(frame().style.transform).toBe('');
    expect(frame().style.width).toBe('820px');
  });

  it('lays the desktop out 1280 px wide at any zoom, and scales it into a narrower box', async () => {
    await open();
    expect(frame().style.width).toBe('1280px');
    await chooseZoom('50%');
    expect(frame().style.width).toBe('1280px');
    expect(frame().style.transform).toBe('scale(0.5)');
    expect(screen.getByTestId('preview-sizer').style.width).toBe('640px');
    await chooseZoom('100%');
    expect(frame().style.transform).toBe('');
    expect(frame().style.width).toBe('1280px');
    // a 1280 px page at 100% is not squeezed into a narrower stage: it keeps its width (the stage scrolls)
    expect(screen.getByTestId('preview-sizer').className).not.toContain('max-w-full');
    expect(frame().className).toContain('max-w-none');
  });

  it('starts the desktop on Fit, a phone and a tablet on 100%, and keeps a chosen zoom for the session', async () => {
    await open();
    expect(screen.getByTestId('zoom-control').dataset.zoom).toBe('fit');
    expect(button('Zoom').textContent).toMatch(/^Fit \d+%$/);
    fireEvent.click(radio('Mobile 390'));
    expect(screen.getByTestId('zoom-control').dataset.zoom).toBe('100');
    fireEvent.click(radio('Tablet 820'));
    expect(button('Zoom').textContent).toBe('100%');
    fireEvent.click(radio('Desktop 1280'));
    expect(screen.getByTestId('zoom-control').dataset.zoom).toBe('fit');
    await chooseZoom('75%');
    fireEvent.click(radio('Tablet 820'));
    expect(button('Zoom').textContent).toBe('75%');
    expect(sessionStorage.getItem('site.editor.zoom')).toBe('75');
    unmountSite();
    await open();
    expect(button('Zoom').textContent).toBe('75%');
  });

  it('fits the 1280 px desktop into a narrow stage by default: the label and the zoom button say the same percentage', async () => {
    // a stage 356 px wide inside (372 with its padding): 356 / 1280 = 27.8%
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return (this as HTMLElement).dataset.testid === 'preview-stage' ? 372 : 0; } });
    try {
      await open();
      expect(button('Zoom').textContent).toBe('Fit 28%');
      expect(screen.getByTestId('preview-width-label').textContent).toBe('1280 px · 28%');
      expect(frame().style.width).toBe('1280px');
      expect(frame().style.transform).toBe('scale(0.278)');
      // a phone is not scaled by the stage unless the person chooses Fit
      fireEvent.click(radio('Mobile 390'));
      expect(screen.getByTestId('preview-width-label').textContent).toBe('390 px');
    } finally {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (HTMLElement.prototype as any).clientWidth;
    }
  });

  it('draws the selection and the hover over the scaled page', async () => {
    await open();
    await chooseZoom('50%');
    // the frame is 400 pixels wide on screen: the page is laid out 800 wide
    const doc = loadFrame('<div data-block-id="p2-h">Hero</div><div data-block-id="p2-t">Text</div>', { 'p2-h': { left: 0, top: 0, width: 800, height: 200 }, 'p2-t': { left: 0, top: 200, width: 800, height: 100 } });
    frame().getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300 }) as DOMRect;
    fireEvent.load(frame());
    clickIn(doc, 'p2-t');
    const sel = screen.getByTestId('canvas-selection');
    expect([sel.style.left, sel.style.top, sel.style.width, sel.style.height]).toEqual(['0px', '100px', '400px', '50px']);
    moveIn(doc, 'p2-h');
    const hover = screen.getByTestId('canvas-hover');
    expect([hover.style.width, hover.style.height]).toEqual(['400px', '100px']);
  });

  it('puts a phone and a tablet in a device frame, the desktop in a hairline, centred, with the width under it', async () => {
    await open();
    const sizer = () => screen.getByTestId('preview-sizer');
    const label = () => screen.getByTestId('preview-width-label').textContent;
    expect(screen.getByTestId('preview-stage').className).toContain('bg-background');
    expect(sizer().dataset.deviceFrame).toBe('desktop');
    expect(sizer().className).toContain('ring-1');
    expect(sizer().className).not.toContain('shadow-lg');
    expect(sizer().className).toContain('mx-auto');
    expect(label()).toBe('1280 px');
    fireEvent.click(radio('Mobile 390'));
    expect(sizer().dataset.deviceFrame).toBe('mobile');
    expect(sizer().className).toContain('rounded-[24px]');
    expect(sizer().className).toContain('shadow-lg');
    expect(sizer().className).toContain('ring-border');
    expect(label()).toBe('390 px');
    fireEvent.click(radio('Tablet 820'));
    expect(sizer().className).toContain('rounded-[16px]');
    expect(label()).toBe('820 px');
    await chooseZoom('50%');
    expect(label()).toBe('820 px · 50%');
    fireEvent.click(radio('Desktop 1280'));
    expect(label()).toBe('1280 px · 50%');
  });

  it('animates the width of the frame when the device changes, and not for people who ask for less motion', async () => {
    await open();
    const cls = screen.getByTestId('preview-sizer').className;
    expect(cls).toContain('transition-[width]');
    expect(cls).toContain('motion-reduce:transition-none');
  });

  describe('Fit', () => {
    const observers: Array<() => void> = [];
    beforeEach(() => {
      observers.length = 0;
      vi.stubGlobal('ResizeObserver', class {
        constructor(private cb: (entries: unknown[]) => void) {
          observers.push(() => this.cb([]));
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      });
    });
    const stage = () => screen.getByTestId('preview-stage');
    const setWidth = (width: number) => Object.defineProperty(stage(), 'clientWidth', { value: width, configurable: true });

    it('computes the scale from the width of the stage and the device, never above 100%, and follows a resize', async () => {
      await open();
      setWidth(516);
      fireEvent.click(radio('Tablet 820'));
      await chooseZoom('Fit');
      // 516 less the stage's padding of 16 is 500 for a page 820 wide
      expect(frame().dataset.scale).toBe('0.61');
      // the zoom button says what Fit came to
      expect(button('Zoom').textContent).toBe('Fit 61%');
      expect(frame().style.transform).toBe('scale(0.61)');
      expect(frame().style.width).toBe('820px');
      setWidth(336);
      act(() => observers.forEach(fire => fire()));
      expect(frame().dataset.scale).toBe('0.39');
      // a stage wider than the device: 100%
      setWidth(1016);
      act(() => observers.forEach(fire => fire()));
      expect(frame().dataset.scale).toBe('1');
      expect(frame().style.transform).toBe('');
      // another device fits again
      setWidth(316);
      act(() => observers.forEach(fire => fire()));
      fireEvent.click(radio('Mobile 390'));
      expect(frame().dataset.scale).toBe('0.769');
    });

    it('stays at 100% for the full-width device', async () => {
      await open();
      setWidth(516);
      await chooseZoom('Fit');
      expect(frame().dataset.scale).toBe('1');
    });
  });

  it('has undo and redo buttons that are off until there is something to undo or redo', async () => {
    await open();
    const undo = () => button('Undo') as HTMLButtonElement;
    const redo = () => button('Redo') as HTMLButtonElement;
    expect([undo().disabled, redo().disabled]).toEqual([true, true]);
    select(/^Hero/);
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'Changed' } });
    expect([undo().disabled, redo().disabled]).toEqual([false, true]);
    expect(undo().getAttribute('aria-label')).toBe('Undo');
    fireEvent.click(undo());
    expect([undo().disabled, redo().disabled]).toEqual([true, false]);
    expect(redo().getAttribute('aria-label')).toBe('Redo');
    fireEvent.click(redo());
    expect([undo().disabled, redo().disabled]).toEqual([false, true]);
  });

  describe('the save state', () => {
    const chip = () => screen.getByRole('status', { name: 'Save status' });

    it('says Saved while nothing changed, Unsaved changes after an edit and Saved again after a save', async () => {
      await open();
      expect(chip().textContent).toBe('Saved');
      expect(chip().dataset.state).toBe('saved');
      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'Changed' } });
      expect(chip().textContent).toBe('Unsaved changes');
      expect(chip().dataset.state).toBe('unsaved');
      fireEvent.click(button('Save'));
      await waitFor(() => expect(chip().textContent).toBe('Saved'));
    });

    it('says Saving… while the server has not answered', async () => {
      let release!: () => void;
      const gate = new Promise<void>(done => {
        release = done;
      });
      await open({ override: async (method, route) => (method === 'PUT' && route === '/pages/p2' ? (await gate, undefined) : undefined) });
      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'Changed' } });
      fireEvent.click(button('Save'));
      await waitFor(() => expect(chip().textContent).toBe('Saving…'));
      expect(chip().dataset.state).toBe('saving');
      release();
      await waitFor(() => expect(chip().textContent).toBe('Saved'));
    });

    it('says Fix errors first, with the reason as its title, while the page has errors', async () => {
      await open();
      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: '' } });
      await waitFor(() => expect(chip().textContent).toBe('Fix errors first'));
      expect(chip().dataset.state).toBe('invalid');
      expect(chip().title).toBe('Fix the marked errors first');
      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'Back' } });
      await waitFor(() => expect(chip().textContent).toBe('Unsaved changes'));
    });

    it('shows nothing about saving to a viewer', async () => {
      await open({}, ['site:read']);
      expect(screen.queryByRole('status', { name: 'Save status' })).toBeNull();
    });
  });
});

describe('full screen', () => {
  const enterFullscreen = async () => chooseMore('Full screen');

  const toggle = () => button('More');
  const exit = () => button('Exit full screen');

  it('covers the whole window above the Console, with the exit button focused and the page behind not scrolling', async () => {
    await open();
    document.body.style.overflow = 'auto';
    expect(root().dataset.fullscreen).toBeUndefined();
    expect(root().className).not.toContain('fixed');
    await enterFullscreen();
    expect(root().dataset.fullscreen).toBe('true');
    expect(root().className).toContain('fixed inset-0');
    // above the Console's header (z-20), sidebar and drawer (z-40), below its dialogs (z-50) and menus (z-60)
    expect(root().className).toContain('z-[45]');
    expect(document.activeElement).toBe(exit());
    expect(screen.queryByRole('button', { name: 'Full screen' })).toBeNull();
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(exit());
    expect(root().dataset.fullscreen).toBeUndefined();
    expect(document.body.style.overflow).toBe('auto');
    expect(document.activeElement).toBe(toggle());
  });

  it('leaves with Escape when no menu or dialog is open, and gives the focus back to the toggle', async () => {
    await open();
    await enterFullscreen();
    press(row(/^Hero/), 'Escape');
    expect(root().dataset.fullscreen).toBeUndefined();
    expect(document.activeElement).toBe(toggle());
  });

  it('lets Escape close a menu first and leaves on the next one', async () => {
    await open();
    await enterFullscreen();
    select(/^Hero/);
    fireEvent.click(button('More actions'));
    const item = await screen.findByRole('menuitem', { name: 'Copy' });
    press(item, 'Escape');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(root().dataset.fullscreen).toBe('true');
    press(row(/^Hero/), 'Escape');
    expect(root().dataset.fullscreen).toBeUndefined();
  });

  it('does not leave on Escape pressed inside a dialog', async () => {
    await open();
    await enterFullscreen();
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'Changed' } });
    fireEvent.click(button('Back to pages'));
    const dialog = await screen.findByRole('dialog');
    // the dialog is a portal on the body, over the editor: its backdrop is above the editor's layer
    expect(dialog.parentElement!.className).toContain('z-50');
    expect(root().className).toContain('z-[45]');
    press(dialog, 'Escape');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(root().dataset.fullscreen).toBe('true');
  });

  it('toggles with Ctrl+Shift+F and Cmd+Shift+F, but not while typing in a field', async () => {
    await open();
    select(/^Hero/);
    press(screen.getByLabelText(/^Title/), 'F', { ctrlKey: true, shiftKey: true });
    expect(root().dataset.fullscreen).toBeUndefined();
    press(row(/^Hero/), 'F', { ctrlKey: true, shiftKey: true });
    expect(root().dataset.fullscreen).toBe('true');
    expect(document.activeElement).toBe(exit());
    const event = new KeyboardEvent('keydown', { key: 'F', metaKey: true, shiftKey: true, bubbles: true, cancelable: true });
    act(() => void row(/^Hero/).dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(root().dataset.fullscreen).toBeUndefined();
    expect(document.activeElement).toBe(toggle());
  });

  it('gives the page scroll back when the editor goes away while full screen', async () => {
    await open();
    document.body.style.overflow = 'scroll';
    await enterFullscreen();
    expect(document.body.style.overflow).toBe('hidden');
    unmountSite();
    expect(document.body.style.overflow).toBe('scroll');
  });

  it('is remembered for the session only, and does not take the focus when it comes back', async () => {
    await open();
    await enterFullscreen();
    expect(sessionStorage.getItem('site.editor.fullscreen')).toBe('1');
    expect(localStorage.length).toBe(0);
    unmountSite();
    await open();
    expect(root().dataset.fullscreen).toBe('true');
    expect(document.activeElement).not.toBe(exit());
    fireEvent.click(exit());
    expect(sessionStorage.getItem('site.editor.fullscreen')).toBeNull();
  });

  it('is not offered on a phone, whatever the session says', async () => {
    phoneMedia();
    sessionStorage.setItem('site.editor.fullscreen', '1');
    await open();
    expect(root().dataset.fullscreen).toBeUndefined();
    fireEvent.click(button('More'));
    await screen.findByRole('menuitem', { name: 'Page settings' });
    expect(screen.queryByRole('menuitem', { name: 'Full screen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Exit full screen' })).toBeNull();
    expect(document.body.style.overflow).not.toBe('hidden');
  });
});
