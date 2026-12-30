import { clampText, cleanText, readText } from './inplaceModel';
import { codePointLength } from '../fieldValue';

/** How an edit ended: `commit` (the value changed and was given to `onCommit`), `unchanged`, `cancel` (Escape), `refused` (required and empty). */
export type EditEnd = 'commit' | 'unchanged' | 'cancel' | 'refused';

export interface EditOptions {
  multiline: boolean;
  /** The longest value, in code points. */
  max?: number;
  required: boolean;
  /** Where to put the caret: a point of the frame document's viewport (the double click); else it goes to the end. */
  at?: { x: number; y: number };
  /** The text after every change (cleaned as it will be stored). */
  onInput?: (text: string) => void;
  /** The new value of a changed text; true when the setting really changed (false: the element gets its old content back). */
  onCommit: (value: string) => boolean;
  /** `viaKey`: ended by Enter or Escape (the focus goes back to the canvas); false: by leaving the element (blur, Tab). */
  onEnd: (how: EditEnd, viaKey: boolean) => void;
}

export interface EditSession {
  el: HTMLElement;
  /** The text as it would be stored now. */
  text: () => string;
  end: (how: 'commit' | 'cancel') => void;
}

/** The caret goes where the point is, else to the end of the element. */
function placeCaret(el: HTMLElement, at?: { x: number; y: number }): void {
  const doc = el.ownerDocument;
  const sel = doc.getSelection?.();
  if (!sel) return;
  let range: Range | null = null;
  if (at) {
    const d = doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null; caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
    try {
      range = d.caretRangeFromPoint?.(at.x, at.y) ?? null;
      if (!range) {
        const pos = d.caretPositionFromPoint?.(at.x, at.y);
        if (pos) {
          range = doc.createRange();
          range.setStart(pos.offsetNode, pos.offset);
          range.collapse(true);
        }
      }
    } catch {
      range = null;
    }
  }
  if (!range || !el.contains(range.startContainer)) {
    range = doc.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * Makes `el` (an element of the frame's document that shows a text setting) editable as plain text and focuses it. The parent does
 * this from outside: nothing is injected into the page. One edit ends once: Enter (a single-line field), Tab and blur save, Escape
 * restores the old content; a required field that is empty is refused (old content back). The limit is held while typing, pasting
 * and dropping; pasted text is always plain text.
 */
export function beginEdit(el: HTMLElement, o: EditOptions): EditSession {
  const doc = el.ownerDocument;
  const original = el.innerHTML;
  const originalText = cleanText(readText(el), o.multiline);
  const prevSpace = el.style.whiteSpace;
  const hadStyle = el.hasAttribute('style');
  const prevSpell = el.getAttribute('spellcheck');
  let ended = false;
  let composing = false;

  const stored = () => cleanText(readText(el), o.multiline);
  const room = (): number => {
    if (o.max === undefined) return Infinity;
    const sel = doc.getSelection?.();
    const inside = sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer) ? codePointLength(sel.toString()) : 0;
    return o.max - (codePointLength(stored()) - inside);
  };

  el.setAttribute('contenteditable', 'plaintext-only');
  // a browser that does not know "plaintext-only" turns it into "inherit": the paste, drop and input handlers keep the text plain
  const supported = (el as HTMLElement & { contentEditable?: string }).contentEditable;
  if (typeof supported === 'string' && supported !== 'plaintext-only') el.setAttribute('contenteditable', 'true');
  el.setAttribute('spellcheck', 'true');
  if (o.multiline) el.style.whiteSpace = 'pre-wrap';

  const changed = () => o.onInput?.(stored());

  /** Puts plain text at the caret (limited to what is left), through the browser's own editing so its undo works. */
  const insertPlain = (raw: string) => {
    let text = cleanText(raw, o.multiline);
    const left = room();
    if (left <= 0) return;
    text = clampText(text, Number.isFinite(left) ? left : undefined);
    if (text === '') return;
    let done: boolean;
    try {
      done = !!doc.execCommand?.('insertText', false, text);
    } catch {
      done = false;
    }
    if (!done) {
      const sel = doc.getSelection?.();
      const range = sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer) ? sel.getRangeAt(0) : null;
      const node = doc.createTextNode(text);
      if (range) {
        range.deleteContents();
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(range);
      } else {
        el.appendChild(node);
      }
    }
    changed();
  };

  /** Cuts the text to the limit (IME input and anything else the handlers could not stop). */
  const enforce = () => {
    if (o.max !== undefined) {
      const text = stored();
      if (codePointLength(text) > o.max) {
        el.textContent = clampText(text, o.max);
        placeCaret(el);
      }
    }
    changed();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (e.key === 'Escape') {
      e.preventDefault();
      finish('cancel', true);
    } else if (e.key === 'Enter') {
      if (!o.multiline) {
        e.preventDefault();
        if (!e.shiftKey) finish('commit', true);
      }
    } else if (e.key === 'Tab') {
      finish('commit', false);
    } else if (mod && (key === 'b' || key === 'i' || key === 'u')) {
      e.preventDefault();
    }
  };
  const onBeforeInput = (e: InputEvent) => {
    if (composing || e.isComposing) return;
    const type = e.inputType;
    if (type.startsWith('format')) {
      e.preventDefault();
    } else if (type === 'insertParagraph' || type === 'insertLineBreak') {
      if (!o.multiline || room() <= 0) e.preventDefault();
    } else if (type === 'insertText' && e.data) {
      const left = room();
      if (codePointLength(e.data) > left) {
        e.preventDefault();
        if (left > 0) insertPlain(clampText(e.data, left));
      }
    } else if (type === 'insertFromPaste' || type === 'insertFromDrop' || type === 'insertFromYank') {
      // the paste and drop handlers insert plain text themselves
      e.preventDefault();
    }
  };
  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    insertPlain(e.clipboardData?.getData('text/plain') ?? '');
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    insertPlain(e.dataTransfer?.getData('text/plain') ?? '');
  };
  const onInput = () => {
    if (!composing) enforce();
  };
  const onCompositionStart = () => {
    composing = true;
  };
  const onCompositionEnd = () => {
    composing = false;
    enforce();
  };
  const onBlur = () => finish('commit', false);

  function restore() {
    el.innerHTML = original;
  }

  function finish(how: 'commit' | 'cancel', viaKey: boolean) {
    if (ended) return;
    ended = true;
    el.removeEventListener('keydown', onKeyDown);
    el.removeEventListener('beforeinput', onBeforeInput as EventListener);
    el.removeEventListener('paste', onPaste);
    el.removeEventListener('drop', onDrop);
    el.removeEventListener('input', onInput);
    el.removeEventListener('compositionstart', onCompositionStart);
    el.removeEventListener('compositionend', onCompositionEnd);
    el.removeEventListener('blur', onBlur);
    let result: EditEnd;
    if (how === 'cancel') {
      restore();
      result = 'cancel';
    } else {
      const value = clampText(stored(), o.max);
      if (o.required && value.trim() === '') {
        restore();
        result = 'refused';
      } else if (value === originalText) {
        restore();
        result = 'unchanged';
      } else if (o.onCommit(value)) {
        result = 'commit';
      } else {
        restore();
        result = 'unchanged';
      }
    }
    el.removeAttribute('contenteditable');
    if (prevSpell === null) el.removeAttribute('spellcheck');
    else el.setAttribute('spellcheck', prevSpell);
    el.style.whiteSpace = prevSpace;
    if (!hadStyle && el.getAttribute('style') === '') el.removeAttribute('style');
    if (doc.activeElement === el) el.blur();
    o.onEnd(result, viaKey);
  }

  el.addEventListener('keydown', onKeyDown);
  el.addEventListener('beforeinput', onBeforeInput as EventListener);
  el.addEventListener('paste', onPaste);
  el.addEventListener('drop', onDrop);
  el.addEventListener('input', onInput);
  el.addEventListener('compositionstart', onCompositionStart);
  el.addEventListener('compositionend', onCompositionEnd);
  el.addEventListener('blur', onBlur);
  el.focus();
  placeCaret(el, o.at);
  changed();

  return { el, text: stored, end: how => finish(how, false) };
}
