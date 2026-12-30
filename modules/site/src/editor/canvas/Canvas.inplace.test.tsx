// @vitest-environment jsdom
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { catalog, type PageDocument } from '@qodalis/site-engine';
import { flatten } from '../model';
import { docOf, leaf } from '../testing';
import { pickMedia } from '../pickMedia';
import Canvas, { type CanvasActions } from './Canvas';

vi.mock('../pickMedia', () => ({ pickMedia: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.mocked(pickMedia).mockReset();
});

const doc = (): PageDocument =>
  docOf(
    leaf('h', 'hero', { title: 'Hello', eyebrow: 'Hi', image: 'm1' }),
    leaf('g', 'heading', { text: 'Only text' }),
    leaf('c', 'cards', { items: [{ title: 'One', text: 'first\nsecond' }, { title: 'Two' }] }),
    leaf('x', 'richText', { body: 'md' }),
  );
const HTML = `
  <header data-qs-part="builtin-header"><div data-block-id="hb"><a id="hf" data-qs-field="text">Menu</a></div></header>
  <div data-block-id="h"><p id="eyebrow" data-qs-field="eyebrow">Hi</p><h1 id="title" data-qs-field="title">Hello</h1><img id="himg" data-qs-media="image" alt=""></div>
  <div data-block-id="g"><h2 id="only" data-qs-field="text">Only text</h2></div>
  <div data-block-id="c"><h3 id="c0" data-qs-field="items.0.title">One</h3><p id="c0t" data-qs-field="items.0.text">first<br>second</p><h3 id="c1" data-qs-field="items.1.title">Two</h3><img id="cimg" data-qs-media="items.1.image" alt=""></div>
  <div data-block-id="x"><p id="md">md</p></div>
  <footer data-qs-part="f1"><div data-block-id="fb"><span id="ff" data-qs-field="text">Foot</span></div></footer>
  <div data-block-id="sh" data-qs-part="p9" class="qs-shared"><div data-block-id="si"><span id="sf" data-qs-field="text">Shared</span></div></div>`;

function mount(opts: { selectedId?: string | null; readOnly?: boolean; narrow?: boolean } = {}) {
  const frame = createRef<HTMLIFrameElement>();
  const actions: CanvasActions = {
    select: vi.fn(), selectPage: vi.fn(), edit: vi.fn(), remove: vi.fn(), duplicate: vi.fn(), moveBy: vi.fn(), toggleHide: vi.fn(), copy: vi.fn(), paste: vi.fn(), drop: vi.fn(), addAt: vi.fn(), setSettings: vi.fn(),
  };
  const onEditing = vi.fn();
  const page = doc();
  const ui = (frameDoc: Document | null, selectedId: string | null) => (
    <Canvas frame={frame} frameDoc={frameDoc} page={page} catalog={catalog} rows={flatten(page)} selectedId={selectedId} scrollToSelected={false} pageKind="page" readOnly={!!opts.readOnly} canPaste={false} actions={actions} onEditing={onEditing}>
      <iframe ref={frame} title="frame" />
    </Canvas>
  );
  const view = render(ui(null, opts.selectedId ?? null));
  frame.current!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }) as DOMRect;
  const fdoc = frame.current!.contentDocument!;
  fdoc.body.innerHTML = HTML;
  fdoc.querySelectorAll<HTMLElement>('[data-qs-field]').forEach(el => (el.tabIndex = -1));
  if (opts.narrow) fdoc.querySelectorAll('[data-block-id]').forEach(el => void (el.getBoundingClientRect = () => ({ left: 0, top: 100, width: 300, height: 100, right: 300, bottom: 200 }) as DOMRect));
  act(() => view.rerender(ui(fdoc, opts.selectedId ?? null)));
  return { actions, onEditing, fdoc, select: (id: string | null) => act(() => view.rerender(ui(fdoc, id))) };
}
const by = (fdoc: Document, id: string) => fdoc.getElementById(id) as HTMLElement;
const dbl = (el: Element, x = 5, y = 5) => act(() => void el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: x, clientY: y })));
const clickEl = (el: Element, detail = 1) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail })));
const keyOn = (el: Element, k: string, init: KeyboardEventInit = {}) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })));
const typeIn = (el: HTMLElement, text: string) => act(() => {
  el.textContent = text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const canvas = () => screen.getByRole('group', { name: 'Page canvas' });

describe('in-place text editing', () => {
  it('starts on a double click on text, selects its block and tells the preview', () => {
    const { fdoc, actions, onEditing } = mount();
    dbl(by(fdoc, 'title'));
    expect(by(fdoc, 'title').getAttribute('contenteditable')).toBe('plaintext-only');
    expect(actions.select).toHaveBeenCalledWith('h');
    expect(onEditing).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId('canvas-editing')).toBeTruthy();
    expect(screen.getByTestId('canvas-editing-hint').textContent).toBe('Editing Title. Enter saves, Escape cancels.');
    expect(screen.getByTestId('canvas-inplace-live').textContent).toBe('Editing Title. Enter saves, Escape cancels.');
  });

  it('selects the block of the text on the second click of a double click, without walking up to a parent', () => {
    const { fdoc, actions } = mount({ selectedId: 'c' });
    clickEl(by(fdoc, 'title'), 2);
    expect(actions.select).toHaveBeenCalledTimes(1);
    expect(actions.select).toHaveBeenCalledWith('h');
  });

  it('starts with Enter or F2 on a selected block that has exactly one text, and Enter edits the block form otherwise', () => {
    const { fdoc, actions } = mount({ selectedId: 'g' });
    fireEvent.keyDown(canvas(), { key: 'F2' });
    expect(by(fdoc, 'only').getAttribute('contenteditable')).toBe('plaintext-only');
    keyOn(by(fdoc, 'only'), 'Escape');
    expect(by(fdoc, 'only').hasAttribute('contenteditable')).toBe(false);
    fireEvent.keyDown(canvas(), { key: 'Enter' });
    expect(by(fdoc, 'only').getAttribute('contenteditable')).toBe('plaintext-only');
    expect(actions.edit).not.toHaveBeenCalled();
  });

  it('keeps Enter for the block form when the block has several texts', () => {
    const { fdoc, actions } = mount({ selectedId: 'h' });
    fireEvent.keyDown(canvas(), { key: 'Enter' });
    expect(actions.edit).toHaveBeenCalledWith('h');
    expect(by(fdoc, 'title').hasAttribute('contenteditable')).toBe(false);
  });

  it('commits a single-line text with Enter as one settings update and gives the focus back to the canvas', () => {
    const { fdoc, actions, onEditing } = mount({ selectedId: 'h' });
    dbl(by(fdoc, 'title'));
    typeIn(by(fdoc, 'title'), 'New title');
    keyOn(by(fdoc, 'title'), 'Enter');
    expect(actions.setSettings).toHaveBeenCalledTimes(1);
    expect(actions.setSettings).toHaveBeenCalledWith('h', { title: 'New title' });
    expect(onEditing).toHaveBeenLastCalledWith(false);
    expect(screen.queryByTestId('canvas-editing')).toBeNull();
    expect(document.activeElement).toBe(canvas());
  });

  it('sets a text of a list row inside the list, and keeps line breaks of a multi-line text', () => {
    const { fdoc, actions } = mount();
    dbl(by(fdoc, 'c1'));
    typeIn(by(fdoc, 'c1'), 'Second');
    keyOn(by(fdoc, 'c1'), 'Enter');
    expect(actions.setSettings).toHaveBeenLastCalledWith('c', { items: [{ title: 'One', text: 'first\nsecond' }, { title: 'Second' }] });
    dbl(by(fdoc, 'c0t'));
    by(fdoc, 'c0t').innerHTML = 'first<br>middle<br>last';
    act(() => void by(fdoc, 'c0t').dispatchEvent(new Event('input', { bubbles: true })));
    keyOn(by(fdoc, 'c0t'), 'Enter');
    expect(actions.setSettings).toHaveBeenCalledTimes(1);
    keyOn(by(fdoc, 'c0t'), 'Tab');
    expect(actions.setSettings).toHaveBeenLastCalledWith('c', { items: [{ title: 'One', text: 'first\nmiddle\nlast' }, { title: 'Two' }] });
  });

  it('removes an optional text that was emptied', () => {
    const { fdoc, actions } = mount();
    dbl(by(fdoc, 'eyebrow'));
    typeIn(by(fdoc, 'eyebrow'), '');
    keyOn(by(fdoc, 'eyebrow'), 'Enter');
    expect(actions.setSettings).toHaveBeenCalledWith('h', { eyebrow: undefined });
  });

  it('cancels with Escape and commits on blur', () => {
    const { fdoc, actions } = mount();
    dbl(by(fdoc, 'title'));
    typeIn(by(fdoc, 'title'), 'Nope');
    keyOn(by(fdoc, 'title'), 'Escape');
    expect(by(fdoc, 'title').textContent).toBe('Hello');
    expect(actions.setSettings).not.toHaveBeenCalled();
    dbl(by(fdoc, 'title'));
    typeIn(by(fdoc, 'title'), 'Blurred');
    act(() => void by(fdoc, 'title').dispatchEvent(new Event('blur')));
    expect(actions.setSettings).toHaveBeenCalledWith('h', { title: 'Blurred' });
  });

  it('refuses an empty required text, restores it and says so', () => {
    const { fdoc, actions } = mount();
    dbl(by(fdoc, 'title'));
    typeIn(by(fdoc, 'title'), '  ');
    keyOn(by(fdoc, 'title'), 'Enter');
    expect(actions.setSettings).not.toHaveBeenCalled();
    expect(by(fdoc, 'title').textContent).toBe('Hello');
    expect(screen.getByTestId('canvas-inplace-float').textContent).toBe('Title is required, the text was kept.');
  });

  it('draws the counter near the limit in a polite live region, and not far from it', () => {
    const { fdoc } = mount();
    dbl(by(fdoc, 'eyebrow'));
    const count = screen.getByTestId('canvas-count');
    expect(count.getAttribute('aria-live')).toBe('polite');
    typeIn(by(fdoc, 'eyebrow'), 'x'.repeat(50));
    expect(count.textContent).toBe('');
    typeIn(by(fdoc, 'eyebrow'), 'x'.repeat(85));
    expect(count.textContent).toBe('85 / 100');
    typeIn(by(fdoc, 'eyebrow'), 'x'.repeat(100));
    expect(count.textContent).toBe('100 / 100');
  });

  it('cuts a paste at the limit of the catalogue', () => {
    const { fdoc, actions } = mount();
    dbl(by(fdoc, 'eyebrow'));
    typeIn(by(fdoc, 'eyebrow'), 'y'.repeat(95));
    // the browser leaves the caret at the end of what was typed
    const range = fdoc.createRange();
    range.selectNodeContents(by(fdoc, 'eyebrow'));
    range.collapse(false);
    fdoc.getSelection()!.removeAllRanges();
    fdoc.getSelection()!.addRange(range);
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    paste.clipboardData = { getData: () => 'z'.repeat(40) };
    act(() => void by(fdoc, 'eyebrow').dispatchEvent(paste));
    keyOn(by(fdoc, 'eyebrow'), 'Enter');
    const value = (vi.mocked(actions.setSettings).mock.calls[0][1] as { eyebrow: string }).eyebrow;
    expect(value).toBe('y'.repeat(95) + 'z'.repeat(5));
  });

  it('keeps the shortcuts of the canvas and of the page quiet while editing', () => {
    const { fdoc, actions } = mount({ selectedId: 'h' });
    dbl(by(fdoc, 'title'));
    for (const init of [{ key: 'Delete' }, { key: 'Backspace' }, { key: 'ArrowDown' }, { key: 'd', ctrlKey: true }, { key: 'c', ctrlKey: true }, { key: 'v', ctrlKey: true }, { key: '/' }, { key: 'z', ctrlKey: true }]) {
      keyOn(by(fdoc, 'title'), init.key, init);
      fireEvent.keyDown(canvas(), init);
    }
    expect(actions.remove).not.toHaveBeenCalled();
    expect(actions.select).not.toHaveBeenCalled();
    expect(actions.duplicate).not.toHaveBeenCalled();
    expect(actions.paste).not.toHaveBeenCalled();
    expect(actions.copy).not.toHaveBeenCalled();
    expect(by(fdoc, 'title').getAttribute('contenteditable')).toBe('plaintext-only');
  });

  it('dims the selection, hides the toolbar and ignores hover and clicks while editing', () => {
    const { fdoc, actions } = mount({ selectedId: 'h' });
    expect(screen.getByRole('toolbar')).toBeTruthy();
    dbl(by(fdoc, 'title'));
    expect(screen.getByTestId('canvas-selection').className).toContain('opacity-30');
    expect(screen.queryByRole('toolbar')).toBeNull();
    act(() => void by(fdoc, 'only').dispatchEvent(new MouseEvent('pointermove', { bubbles: true })));
    expect(screen.queryByTestId('canvas-hover')).toBeNull();
    expect(screen.queryByTestId('canvas-field-hover')).toBeNull();
    clickEl(by(fdoc, 'title'));
    expect(actions.select).toHaveBeenCalledTimes(0);
  });

  it('draws a dotted underline over editable text under the pointer, in the parent, and the text cursor in the page', () => {
    const { fdoc } = mount();
    act(() => void by(fdoc, 'title').dispatchEvent(new MouseEvent('pointermove', { bubbles: true })));
    expect(screen.getByTestId('canvas-field-hover')).toBeTruthy();
    expect(fdoc.querySelector('style[data-qd-editor]')!.textContent).toContain('[data-qs-field]{cursor:text}');
    act(() => void by(fdoc, 'md').dispatchEvent(new MouseEvent('pointermove', { bubbles: true })));
    expect(screen.queryByTestId('canvas-field-hover')).toBeNull();
    expect(fdoc.querySelectorAll('[data-testid]').length).toBe(0);
  });

  it('keeps the hint out of the toolbar: it is in the status line and the drag handle tooltip, for a block with text only', () => {
    const { select } = mount({ selectedId: 'h' });
    expect(screen.queryByTestId('canvas-inplace-hint')).toBeNull();
    expect(screen.getByTestId('canvas-live').textContent).toBe('Selected: Hero. Double-click text to edit it');
    select('x');
    expect(screen.getByTestId('canvas-live').textContent).not.toContain('Double-click');
  });

  it('says the same on a narrow block', () => {
    mount({ selectedId: 'h', narrow: true });
    expect(screen.queryByTestId('canvas-inplace-hint')).toBeNull();
    expect(screen.getByTestId('canvas-live').textContent).toBe('Selected: Hero. Double-click text to edit it');
  });

  it('cannot edit when the editor is read-only', () => {
    const { fdoc, onEditing } = mount({ selectedId: 'g', readOnly: true });
    dbl(by(fdoc, 'title'));
    fireEvent.keyDown(canvas(), { key: 'F2' });
    expect(by(fdoc, 'title').hasAttribute('contenteditable')).toBe(false);
    expect(by(fdoc, 'only').hasAttribute('contenteditable')).toBe(false);
    expect(onEditing).not.toHaveBeenCalled();
    expect(screen.queryByTestId('canvas-inplace-hint')).toBeNull();
    expect(fdoc.querySelector('style[data-qd-editor]')!.textContent).toBe('[data-block-id]{cursor:pointer}');
  });

  it('does not edit text of a part, and says where it is edited', () => {
    const { fdoc } = mount();
    dbl(by(fdoc, 'hf'));
    expect(by(fdoc, 'hf').hasAttribute('contenteditable')).toBe(false);
    const hint = screen.getByTestId('canvas-inplace-float');
    expect(hint.textContent).toBe('Edit header');
    expect(hint.getAttribute('aria-disabled')).toBe('true');
    dbl(by(fdoc, 'ff'));
    expect(screen.getByTestId('canvas-inplace-float').textContent).toBe('Edit footer');
    dbl(by(fdoc, 'sf'));
    expect(screen.getByTestId('canvas-inplace-float').textContent).toBe('Edit shared block');
    expect(by(fdoc, 'sf').hasAttribute('contenteditable')).toBe(false);
    // the underline is not offered there either
    act(() => void by(fdoc, 'hf').dispatchEvent(new MouseEvent('pointermove', { bubbles: true })));
    expect(screen.queryByTestId('canvas-field-hover')).toBeNull();
  });

  it('lets the hint of a part go after a while', () => {
    vi.useFakeTimers();
    const { fdoc } = mount();
    dbl(by(fdoc, 'hf'));
    expect(screen.getByTestId('canvas-inplace-float')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(3000));
    expect(screen.queryByTestId('canvas-inplace-float')).toBeNull();
  });
});

describe('in-place picture replacement', () => {
  it('opens the picker on a click on the picture of the selected block and sets the chosen file', async () => {
    vi.mocked(pickMedia).mockResolvedValue({ id: 'm9' } as never);
    const { fdoc, actions } = mount({ selectedId: 'h' });
    clickEl(by(fdoc, 'himg'));
    expect(pickMedia).toHaveBeenCalledWith('image');
    await act(async () => {});
    expect(actions.setSettings).toHaveBeenCalledTimes(1);
    expect(actions.setSettings).toHaveBeenCalledWith('h', { image: 'm9' });
  });

  it('only selects the block on the first click', () => {
    const { fdoc, actions } = mount();
    clickEl(by(fdoc, 'himg'));
    expect(pickMedia).not.toHaveBeenCalled();
    expect(actions.select).toHaveBeenCalledWith('h');
  });

  it('sets a picture inside a list row at its place', async () => {
    vi.mocked(pickMedia).mockResolvedValue({ id: 'm7' } as never);
    const { fdoc, actions } = mount({ selectedId: 'c' });
    clickEl(by(fdoc, 'cimg'));
    await act(async () => {});
    expect(actions.setSettings).toHaveBeenCalledWith('c', { items: [{ title: 'One', text: 'first\nsecond' }, { title: 'Two', image: 'm7' }] });
  });

  it('changes nothing when the picker is closed without a choice', async () => {
    vi.mocked(pickMedia).mockResolvedValue(null);
    const { fdoc, actions } = mount({ selectedId: 'h' });
    clickEl(by(fdoc, 'himg'));
    await act(async () => {});
    expect(actions.setSettings).not.toHaveBeenCalled();
  });

  it('is not offered to a read-only viewer', () => {
    const { fdoc } = mount({ selectedId: 'h', readOnly: true });
    clickEl(by(fdoc, 'himg'));
    expect(pickMedia).not.toHaveBeenCalled();
  });
});
