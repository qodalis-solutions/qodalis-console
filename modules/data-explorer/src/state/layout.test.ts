// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clampLayout, defaultEditorHeight, DEFAULT_LAYOUT, loadLayout, saveLayout } from './layout';

describe('layout', () => {
  beforeEach(() => localStorage.clear());
  it('defaults', () => {
    expect(DEFAULT_LAYOUT).toEqual({ leftWidth: 288, leftCollapsed: false, editorHeight: null, maximized: null, savedOpen: true, historyOpen: false });
    expect(loadLayout()).toEqual(DEFAULT_LAYOUT);
  });
  it('round-trips', () => {
    const layout = { leftWidth: 320, leftCollapsed: true, editorHeight: 400, maximized: 'results' as const, savedOpen: false, historyOpen: true };
    saveLayout(layout);
    expect(loadLayout()).toEqual(layout);
    expect(localStorage.getItem('qodalis-console.data-explorer.layout')).toBeTruthy();
  });
  it('clamps the sizes on load', () => {
    expect(clampLayout({ leftWidth: 10, editorHeight: 99999 })).toMatchObject({ leftWidth: 200, editorHeight: 1200 });
    expect(clampLayout({ leftWidth: 9000, editorHeight: 5 })).toMatchObject({ leftWidth: 560, editorHeight: 120 });
  });
  it('replaces wrong values with the defaults', () => {
    expect(clampLayout({ leftWidth: 'wide', leftCollapsed: 'yes', editorHeight: NaN, maximized: 'both' })).toEqual(DEFAULT_LAYOUT);
    for (const bad of [null, 5, 'x', [], undefined]) expect(clampLayout(bad)).toEqual(DEFAULT_LAYOUT);
  });
  it('a layout stored before the lists existed gets their defaults, wrong values too', () => {
    expect(clampLayout({ leftWidth: 300, leftCollapsed: false, editorHeight: 300, maximized: null })).toMatchObject({ savedOpen: true, historyOpen: false });
    expect(clampLayout({ savedOpen: 'no', historyOpen: 1 })).toMatchObject({ savedOpen: true, historyOpen: false });
    expect(clampLayout({ savedOpen: false, historyOpen: true })).toMatchObject({ savedOpen: false, historyOpen: true });
  });
  it('corrupt JSON gives the defaults', () => {
    localStorage.setItem('qodalis-console.data-explorer.layout', '{nope');
    expect(loadLayout()).toEqual(DEFAULT_LAYOUT);
  });
  it('blocked storage gives the defaults and saving does not throw', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(loadLayout()).toEqual(DEFAULT_LAYOUT);
    expect(() => saveLayout(DEFAULT_LAYOUT)).not.toThrow();
    get.mockRestore();
    set.mockRestore();
  });
  it('gives the editor 45% of the column, at least room for ten lines and the bar, and leaves the results their minimum', () => {
    expect(defaultEditorHeight(724)).toBe(326);
    expect(defaultEditorHeight(500)).toBe(300);
    expect(defaultEditorHeight(380)).toBe(260);
  });
  it('reads the old fixed default (260) as not chosen, and keeps a size the reader dragged', () => {
    expect(clampLayout({ editorHeight: 260 }).editorHeight).toBeNull();
    expect(clampLayout({ editorHeight: 410 }).editorHeight).toBe(410);
  });
});
