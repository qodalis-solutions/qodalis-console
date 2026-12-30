// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { ALL, renderSite, unmountSite } from './test/mount';

/** The width the editor's root measures (jsdom measures nothing). */
let rootWidth = 0;
beforeEach(() => {
  sessionStorage.clear();
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return (this as HTMLElement).dataset.testid === 'editor-root' ? rootWidth : 0; } });
});
afterEach(() => {
  unmountSite();
  vi.unstubAllGlobals();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (HTMLElement.prototype as any).clientWidth;
  sessionStorage.clear();
});

const open = async (width: number) => {
  rootWidth = width;
  await renderSite('/s1/pages/p2', {}, ALL);
  await screen.findByTestId('editor-grid');
};
const toggle = () => screen.queryByRole('button', { name: 'Panels' });
const drawer = () => screen.getByTestId('editor-drawer');

describe('the left panel as a drawer in a narrow editor', () => {
  it('is in the grid, with no Panels button, in a wide editor', async () => {
    await open(1400);
    expect(screen.getByTestId('editor-grid').dataset.panels).toBe('inline');
    expect(screen.queryByTestId('editor-drawer')).toBeNull();
    expect(toggle()).toBeNull();
    expect(screen.getByRole('tree', { name: 'Outline' })).toBeTruthy();
  });

  it('keeps the inline layout at 1100 px and above, and the small-screen rules below 760 px', async () => {
    await open(1100);
    expect(screen.getByTestId('editor-grid').dataset.panels).toBe('inline');
    unmountSite();
    await open(759);
    expect(screen.getByTestId('editor-grid').dataset.panels).toBe('inline');
    expect(toggle()).toBeNull();
  });

  it('becomes a closed drawer under 1100 px, opened by the Panels button (aria-expanded), with a 17 rem right panel', async () => {
    await open(790);
    const grid = screen.getByTestId('editor-grid');
    expect(grid.dataset.panels).toBe('drawer');
    expect(grid.className).toContain('grid-cols-[minmax(0,1fr)_17rem]');
    expect(grid.className).not.toContain('22rem');
    expect(toggle()!.getAttribute('aria-expanded')).toBe('false');
    expect(drawer().hidden).toBe(true);
    expect(screen.queryByRole('tree', { name: 'Outline' })).toBeNull();
    fireEvent.click(toggle()!);
    expect(toggle()!.getAttribute('aria-expanded')).toBe('true');
    expect(toggle()!.getAttribute('aria-controls')).toBe(drawer().id);
    expect(drawer().hidden).toBe(false);
    expect(drawer().className).toContain('absolute');
    expect(drawer().className).toContain('shadow-lg');
    expect(drawer().className).toContain('bg-surface');
    expect(screen.getByRole('tree', { name: 'Outline' })).toBeTruthy();
    fireEvent.click(toggle()!);
    expect(toggle()!.getAttribute('aria-expanded')).toBe('false');
    expect(drawer().hidden).toBe(true);
  });

  it('closes on Escape, with the focus back on the Panels button', async () => {
    await open(790);
    fireEvent.click(toggle()!);
    fireEvent.keyDown(screen.getByRole('tree', { name: 'Outline' }), { key: 'Escape' });
    expect(drawer().hidden).toBe(true);
    expect(document.activeElement).toBe(toggle());
  });

  it('closes on a press outside, and stays open for a press inside', async () => {
    await open(790);
    fireEvent.click(toggle()!);
    fireEvent.pointerDown(screen.getByRole('tree', { name: 'Outline' }));
    expect(drawer().hidden).toBe(false);
    fireEvent.pointerDown(screen.getByTestId('preview-stage'));
    expect(drawer().hidden).toBe(true);
  });

  it('closes after a block is chosen in Blocks (it is inserted)', async () => {
    await open(790);
    fireEvent.click(toggle()!);
    fireEvent.click(screen.getByRole('tab', { name: 'Blocks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    expect(drawer().hidden).toBe(true);
    expect(toggle()!.getAttribute('aria-expanded')).toBe('false');
  });

  it('goes back to the inline panel when the editor grows', async () => {
    await open(790);
    fireEvent.click(toggle()!);
    expect(drawer().hidden).toBe(false);
    unmountSite();
    await open(1300);
    expect(screen.getByTestId('editor-grid').dataset.panels).toBe('inline');
    expect(screen.queryByRole('button', { name: 'Panels' })).toBeNull();
  });
});
