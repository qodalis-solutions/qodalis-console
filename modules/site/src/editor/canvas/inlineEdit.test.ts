// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { beginEdit, type EditOptions } from './inlineEdit';

afterEach(() => {
  document.body.innerHTML = '';
});

function setup(html = 'Hello', extra: Partial<EditOptions> = {}) {
  const el = document.createElement('h1');
  el.tabIndex = -1;
  el.innerHTML = html;
  document.body.appendChild(el);
  const onCommit = vi.fn(() => true);
  const onEnd = vi.fn();
  const onInput = vi.fn();
  const session = beginEdit(el, { multiline: false, required: false, onCommit, onEnd, onInput, ...extra });
  return { el, onCommit, onEnd, onInput, session };
}
const key = (el: Element, k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(e);
  return e;
};
const type = (el: HTMLElement, text: string) => {
  el.textContent = text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const paste = (el: Element, plain: string, html = `<b>${plain}</b>`) => {
  const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
  e.clipboardData = { getData: (t: string) => (t === 'text/plain' ? plain : t === 'text/html' ? html : '') };
  el.dispatchEvent(e);
  return e;
};
const beforeInput = (el: Element, inputType: string, data?: string) => {
  const e = new Event('beforeinput', { bubbles: true, cancelable: true }) as Event & { inputType: string; data?: string };
  e.inputType = inputType;
  e.data = data;
  el.dispatchEvent(e);
  return e;
};

describe('beginEdit', () => {
  it('makes the element editable as plain text and puts the caret at its end', () => {
    const { el, onInput } = setup();
    expect(el.getAttribute('contenteditable')).toBe('plaintext-only');
    const sel = document.getSelection()!;
    expect(sel.rangeCount).toBe(1);
    expect(sel.getRangeAt(0).collapsed).toBe(true);
    expect(el.contains(sel.getRangeAt(0).startContainer)).toBe(true);
    expect(onInput).toHaveBeenCalledWith('Hello');
  });

  it('falls back to contenteditable=true where plaintext-only is not known', () => {
    const el = document.createElement('p');
    document.body.appendChild(el);
    Object.defineProperty(el, 'contentEditable', { configurable: true, get: () => 'inherit' });
    beginEdit(el, { multiline: false, required: false, onCommit: () => true, onEnd: vi.fn() });
    expect(el.getAttribute('contenteditable')).toBe('true');
  });

  it('inserts pasted text as plain text only, never the html of the clipboard', () => {
    const { el } = setup('Hi');
    const e = paste(el, '<i>x</i> there');
    expect(e.defaultPrevented).toBe(true);
    expect(el.querySelector('b, i')).toBeNull();
    expect(el.textContent).toBe('Hi<i>x</i> there');
  });

  it('commits a single-line field on Enter, ignores Shift+Enter and turns pasted line breaks into spaces', () => {
    const { el, onCommit, onEnd } = setup('Hi');
    const shift = key(el, 'Enter', { shiftKey: true });
    expect(shift.defaultPrevented).toBe(true);
    expect(onCommit).not.toHaveBeenCalled();
    paste(el, 'a\nb');
    expect(el.textContent).toBe('Hia b');
    const enter = key(el, 'Enter');
    expect(enter.defaultPrevented).toBe(true);
    expect(onCommit).toHaveBeenCalledWith('Hia b');
    expect(onEnd).toHaveBeenCalledWith('commit', true);
    expect(el.hasAttribute('contenteditable')).toBe(false);
  });

  it('keeps line breaks of a multi-line field, stores them as \\n, and Enter does not commit', () => {
    const { el, onCommit, onEnd, session } = setup('one', { multiline: true });
    expect(el.style.whiteSpace).toBe('pre-wrap');
    const enter = key(el, 'Enter');
    expect(enter.defaultPrevented).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
    paste(el, 'x\r\ny');
    expect(session.text()).toBe('onex\ny');
    el.innerHTML = 'one<br>two<br>';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    expect(session.text()).toBe('one\ntwo');
    key(el, 'Tab');
    expect(onCommit).toHaveBeenCalledWith('one\ntwo');
    expect(onEnd).toHaveBeenCalledWith('commit', false);
    expect(el.style.whiteSpace).toBe('');
    expect(el.hasAttribute('style')).toBe(false);
  });

  it('restores the original content on Escape', () => {
    const { el, onCommit, onEnd } = setup('<em>Old</em> text');
    type(el, 'changed');
    const e = key(el, 'Escape');
    expect(e.defaultPrevented).toBe(true);
    expect(el.innerHTML).toBe('<em>Old</em> text');
    expect(onCommit).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledWith('cancel', true);
  });

  it('commits on blur and ends only once', () => {
    const { el, onCommit, onEnd } = setup('Hi');
    type(el, 'Hey');
    el.dispatchEvent(new Event('blur'));
    key(el, 'Enter');
    el.dispatchEvent(new Event('blur'));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('Hey');
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith('commit', false);
  });

  it('does not commit text that did not change and brings the element back as it was', () => {
    const { el, onCommit, onEnd } = setup('<span>Same</span>');
    type(el, 'Same');
    key(el, 'Enter');
    expect(onCommit).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledWith('unchanged', true);
    expect(el.innerHTML).toBe('<span>Same</span>');
  });

  it('gives the old content back when the commit changed nothing', () => {
    const { el, onEnd } = setup('Old', { onCommit: () => false });
    type(el, 'New');
    key(el, 'Enter');
    expect(el.textContent).toBe('Old');
    expect(onEnd).toHaveBeenCalledWith('unchanged', true);
  });

  it('refuses an empty value of a required field: the old text comes back and nothing is committed', () => {
    const { el, onCommit, onEnd } = setup('Keep me', { required: true });
    type(el, '   ');
    key(el, 'Enter');
    expect(onCommit).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledWith('refused', true);
    expect(el.textContent).toBe('Keep me');
    // an optional field may be emptied
    const free = setup('x', { required: false });
    type(free.el, '');
    key(free.el, 'Enter');
    expect(free.onCommit).toHaveBeenCalledWith('');
  });

  it('holds the limit: a paste is cut, typing past it is stopped, text that got through is trimmed', () => {
    const { el, onInput, session } = setup('abcd', { max: 6 });
    paste(el, 'EFGHIJ');
    expect(el.textContent).toBe('abcdEF');
    expect(onInput).toHaveBeenLastCalledWith('abcdEF');
    expect(beforeInput(el, 'insertText', 'z').defaultPrevented).toBe(true);
    type(el, 'abcdefghi');
    expect(session.text()).toBe('abcdef');
    // below the limit typing goes through
    type(el, 'ab');
    expect(beforeInput(el, 'insertText', 'c').defaultPrevented).toBe(false);
  });

  it('counts code points, not UTF-16 units', () => {
    const { el } = setup('', { max: 2 });
    paste(el, '😀😀😀');
    expect([...(el.textContent ?? '')]).toHaveLength(2);
  });

  it('refuses formatting and a line break in a single-line field', () => {
    const { el } = setup('x');
    expect(beforeInput(el, 'formatBold').defaultPrevented).toBe(true);
    expect(beforeInput(el, 'insertParagraph').defaultPrevented).toBe(true);
    expect(key(el, 'b', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(key(el, 'i', { metaKey: true }).defaultPrevented).toBe(true);
    const multi = setup('x', { multiline: true });
    expect(beforeInput(multi.el, 'insertParagraph').defaultPrevented).toBe(false);
  });

  it('does not let the keys of the edit out to the page', () => {
    const { el } = setup('x');
    const seen = vi.fn();
    document.body.addEventListener('keydown', seen);
    key(el, 'Delete');
    key(el, 'ArrowLeft');
    key(el, 'z', { ctrlKey: true });
    expect(seen).not.toHaveBeenCalled();
  });

  it('waits for the end of an IME composition before cutting to the limit', () => {
    const { el, session } = setup('ab', { max: 3 });
    el.dispatchEvent(new Event('compositionstart'));
    type(el, 'abcdef');
    expect(session.text()).toBe('abcdef');
    el.dispatchEvent(new Event('compositionend'));
    expect(session.text()).toBe('abc');
  });

  it('can be ended from outside', () => {
    const { el, onEnd, onCommit, session } = setup('x');
    type(el, 'y');
    session.end('commit');
    expect(onCommit).toHaveBeenCalledWith('y');
    expect(onEnd).toHaveBeenCalledWith('commit', false);
    session.end('cancel');
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
