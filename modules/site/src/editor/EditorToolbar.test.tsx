// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import EditorToolbar, { type EditorToolbarProps } from './EditorToolbar';
import { barMode } from './barMode';

const base: EditorToolbarProps = {
  title: 'About us', state: 'published', dirty: false, readOnly: false, canUndo: true, canRedo: false, device: 'desktop', showDevices: true, zoom: 100,
  settingsOn: false, canPublish: true, saving: false, publishing: false, saveOff: null, saveState: 'saved', fullscreen: false, viewUrl: '/about',
  onBack: vi.fn(), onUndo: vi.fn(), onRedo: vi.fn(), onDevice: vi.fn(), onZoom: vi.fn(), onFullscreen: vi.fn(), onSettings: vi.fn(), onRevisions: vi.fn(), onSave: vi.fn(), onSaveAndPublish: vi.fn(),
};

let width = 0;
const observers: Array<() => void> = [];
beforeEach(() => {
  width = 0;
  observers.length = 0;
  vi.stubGlobal('ResizeObserver', class {
    constructor(private cb: () => void) {
      observers.push(() => this.cb());
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return (this as HTMLElement).dataset.testid === 'host' ? width : 0; } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (HTMLElement.prototype as any).clientWidth;
});

function mount(props: Partial<EditorToolbarProps> = {}, at = 0) {
  width = at;
  const node = (p: Partial<EditorToolbarProps>) => <div data-testid="host"><EditorToolbar {...base} {...props} {...p} /></div>;
  const view = render(node({}));
  return {
    resize: (w: number) => {
      width = w;
      act(() => observers.forEach(fire => fire()));
    },
    again: (p: Partial<EditorToolbarProps>) => view.rerender(node(p)),
  };
}
const bar = () => screen.getByTestId('editor-bar');
const more = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  const menu = await screen.findByRole('menu');
  return within(menu).getAllByRole('menuitem').map(i => i.textContent?.replace('✓', '').trim());
};

describe('barMode', () => {
  it('shows everything when the width is not known, and collapses by the width of the editor', () => {
    expect(barMode(0)).toEqual({ wide: true, tiny: false, labels: true });
    expect(barMode(1280)).toEqual({ wide: true, tiny: false, labels: false });
    expect(barMode(1279)).toEqual({ wide: false, tiny: false, labels: false });
    expect(barMode(1440).labels).toBe(true);
    expect(barMode(900).tiny).toBe(false);
    expect(barMode(899).tiny).toBe(true);
  });
});

describe('the editor bar', () => {
  it('is one row that never wraps, in three clusters', () => {
    mount();
    expect(bar().className).toContain('flex-nowrap');
    expect(bar().className).not.toContain('flex-wrap');
    expect(screen.getByRole('radiogroup', { name: 'Preview width' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zoom' })).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('shows the address and the state in words at 1280 px and more, and offers More only the three actions', async () => {
    mount({}, 1280);
    expect(screen.getByRole('link', { name: 'View' })).toBeTruthy();
    expect(screen.getByText('Published')).toBeTruthy();
    expect(await more()).toEqual(['Page settings', 'Revisions', 'Full screen']);
  });

  it('moves the address into the More menu below 1280 px, measured on the editor and not on the window', async () => {
    const ui = mount({}, 1300);
    expect(screen.getByRole('link', { name: 'View' })).toBeTruthy();
    ui.resize(1100);
    expect(screen.queryByRole('link', { name: 'View' })).toBeNull();
    expect(bar().dataset.wide).toBe('false');
    expect(await more()).toEqual(['Page settings', 'Revisions', 'Full screen', 'View']);
    expect(bar().className).toContain('flex-nowrap');
  });

  it('opens the address from the menu in a new window', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    mount({}, 1000);
    await more();
    fireEvent.click(screen.getByRole('menuitem', { name: 'View' }));
    expect(open).toHaveBeenCalledWith('/about', '_blank', 'noopener,noreferrer');
    open.mockRestore();
  });

  it('has no View entry for a page that is not published', async () => {
    mount({ viewUrl: null }, 1000);
    expect(await more()).toEqual(['Page settings', 'Revisions', 'Full screen']);
  });

  it('turns the state into a dot below 900 px and the back button into an icon', () => {
    const ui = mount({}, 1000);
    expect(screen.getByText('Published')).toBeTruthy();
    expect(screen.queryByTestId('state-dot')).toBeNull();
    ui.resize(800);
    expect(screen.queryByText('Published')).toBeNull();
    const dot = screen.getByTestId('state-dot');
    expect(dot.getAttribute('aria-label')).toBe('State: Published');
    expect(dot.className).toContain('rounded-full');
    const back = screen.getByRole('button', { name: 'Back to pages' });
    expect(back.textContent).toBe('');
    expect(bar().className).toContain('flex-nowrap');
  });

  it('names the devices only on a very wide editor; the width is in the name and tooltip', () => {
    const ui = mount({}, 1300);
    const radio = screen.getByRole('radio', { name: 'Tablet 820' });
    expect(radio.textContent).toBe('');
    ui.resize(1500);
    expect(screen.getByRole('radio', { name: 'Tablet 820' }).textContent).toBe('Tablet');
    act(() => screen.getByRole('radio', { name: 'Tablet 820' }).focus());
    expect(screen.getByRole('tooltip').textContent).toBe('Tablet 820');
  });

  it('keeps the device radio group semantics', () => {
    const onDevice = vi.fn();
    mount({ onDevice });
    const checked = screen.getAllByRole('radio').filter(r => r.getAttribute('aria-checked') === 'true');
    expect(checked.map(r => r.getAttribute('aria-label'))).toEqual(['Desktop 1280']);
    fireEvent.keyDown(checked[0], { key: 'ArrowLeft' });
    expect(onDevice).toHaveBeenCalledWith('tablet');
  });

  it('has undo and redo as icon buttons with labels, disabled states and tooltips', () => {
    const onUndo = vi.fn();
    mount({ onUndo });
    const undo = screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement;
    const redo = screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement;
    expect([undo.disabled, redo.disabled]).toEqual([false, true]);
    expect(undo.className).toContain('h-8 w-8');
    expect(undo.textContent).toBe('');
    act(() => undo.focus());
    expect(screen.getByRole('tooltip').textContent).toBe('Undo (Ctrl+Z)');
    fireEvent.click(undo);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('shows only the way back and the menu to a viewer', async () => {
    mount({ readOnly: true });
    for (const name of ['Save', 'Save and publish', 'Undo', 'Redo']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(await more()).toEqual(['Page settings', 'Revisions', 'Full screen']);
  });

  it('marks Page settings as on in the menu, and runs the actions', async () => {
    const onSettings = vi.fn();
    const onRevisions = vi.fn();
    const onFullscreen = vi.fn();
    mount({ settingsOn: true, onSettings, onRevisions, onFullscreen });
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect((await screen.findByRole('menuitem', { name: 'Page settings' })).textContent).toContain('✓');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Page settings' }));
    expect(onSettings).toHaveBeenCalledTimes(1);
    await more();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Revisions' }));
    expect(onRevisions).toHaveBeenCalledTimes(1);
    await more();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Full screen' }));
    expect(onFullscreen).toHaveBeenCalledWith(true);
  });

  it('shows Exit full screen in the bar while on full screen, and not the entry in the menu', async () => {
    const onFullscreen = vi.fn();
    mount({ fullscreen: true, onFullscreen });
    fireEvent.click(screen.getByRole('button', { name: 'Exit full screen' }));
    expect(onFullscreen).toHaveBeenCalledWith(false);
    expect(await more()).toEqual(['Page settings', 'Revisions']);
  });

  it('hands the More button to the editor, to give the focus back after full screen', () => {
    const toggle = vi.fn();
    mount({ toggleButton: toggle });
    expect((toggle.mock.calls.at(-1)![0] as HTMLButtonElement).getAttribute('aria-label')).toBe('More');
  });

  it('may wrap on a phone, where only the page itself shows', () => {
    mount({ showDevices: false });
    expect(bar().className).toContain('flex-wrap');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zoom' })).toBeNull();
  });
});

describe('the zoom control', () => {
  it('is a small button with the zoom, and Fit with the percentage it came to', () => {
    const ui = mount();
    const zoom = screen.getByRole('button', { name: 'Zoom' });
    expect(zoom.textContent).toBe('100%');
    expect(zoom.className).toContain('w-20');
    ui.again({ zoom: 'fit', scale: 0.634 });
    expect(screen.getByRole('button', { name: 'Zoom' }).textContent).toBe('Fit 63%');
  });

  it('opens the four choices with the current one checked, and chooses with the mouse', async () => {
    const onZoom = vi.fn();
    mount({ zoom: 75, onZoom });
    fireEvent.click(screen.getByRole('button', { name: 'Zoom' }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map(i => i.textContent?.replace('✓', '').trim())).toEqual(['50%', '75%', '100%', 'Fit']);
    expect(items.map(i => i.textContent?.includes('✓'))).toEqual([false, true, false, false]);
    fireEvent.click(items[0]);
    expect(onZoom).toHaveBeenCalledWith(50);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens with the arrow key, moves with the arrows and chooses with Enter; Escape closes and gives the focus back', async () => {
    const onZoom = vi.fn();
    mount({ onZoom });
    const zoom = screen.getByRole('button', { name: 'Zoom' });
    act(() => zoom.focus());
    fireEvent.keyDown(zoom, { key: 'ArrowDown' });
    const menu = await screen.findByRole('menu');
    expect(zoom.getAttribute('aria-expanded')).toBe('true');
    // ArrowDown from the button lands on the first item; the arrows move the focus, Enter (a click on the focused button) chooses
    expect(document.activeElement?.textContent).toContain('50%');
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toContain('75%');
    fireEvent.keyDown(menu, { key: 'End' });
    expect(document.activeElement?.textContent).toBe('Fit');
    fireEvent.click(document.activeElement!);
    expect(onZoom).toHaveBeenCalledWith('fit');
    fireEvent.keyDown(zoom, { key: 'ArrowDown' });
    fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(zoom);
  });

  it('shows Fit with the scale it came to, and names the desktop with its layout width', () => {
    mount({ zoom: 'fit', scale: 0.27 });
    expect(screen.getByRole('button', { name: 'Zoom' }).textContent).toBe('Fit 27%');
    expect(screen.getByRole('radio', { name: 'Desktop 1280' })).toBeTruthy();
  });

  it('takes the width from the editor when it passes one, and measures it itself otherwise', () => {
    mount({ editorWidth: 700 }, 1500);
    expect(bar().getAttribute('data-wide')).toBe('false');
    cleanup();
    mount({}, 1500);
    expect(bar().getAttribute('data-wide')).toBe('true');
  });

  it('has the Panels button only when the editor passes the drawer, at the start of the bar, with its state', () => {
    const onToggle = vi.fn();
    mount({});
    expect(screen.queryByRole('button', { name: 'Panels' })).toBeNull();
    cleanup();
    mount({ panels: { open: false, controls: 'drawer', onToggle } });
    const button = screen.getByRole('button', { name: 'Panels' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-controls')).toBe('drawer');
    expect(bar().querySelector('button')).toBe(button);
    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
