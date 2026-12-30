import type { BlockDefinition } from '@qodalis/site-engine';
import { codePointLength, maxLengthOf, type AnyField } from '../fieldValue';

/** The catalogue's field a settings path (`title`, `items.2.title`) names, with the path of its label (`<type>.<field>`, a list row's `<type>.<list>.<field>`). */
export function fieldAt(def: Pick<BlockDefinition, 'type' | 'fields'>, path: string): { field: AnyField; labelPath: string } | null {
  const parts = path.split('.');
  const top = (def.fields as AnyField[]).find(f => f.name === parts[0]);
  if (!top) return null;
  if (parts.length === 1) return { field: top, labelPath: `${def.type}.${top.name}` };
  if (parts.length !== 3 || top.type !== 'list' || !/^\d+$/.test(parts[1])) return null;
  const inner = ((top.itemFields ?? []) as AnyField[]).find(f => f.name === parts[2]);
  return inner ? { field: inner, labelPath: `${def.type}.${top.name}.${inner.name}` } : null;
}

/** The value at a settings path (undefined when it is not there). */
export function valueAt(settings: Readonly<Record<string, unknown>>, path: string): unknown {
  let cur: unknown = settings;
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/**
 * The patch (for the editor's settings update) that sets `value` at a settings path: `{ title: 'x' }`, or for a list row
 * `{ items: [...the list with the row changed] }`. `undefined` removes the setting. Null when the path does not exist.
 */
export function patchAt(settings: Readonly<Record<string, unknown>>, path: string, value: unknown): Record<string, unknown> | null {
  const parts = path.split('.');
  if (parts.length === 1) return { [parts[0]]: value };
  if (parts.length !== 3) return null;
  const list = settings[parts[0]];
  const index = Number(parts[1]);
  if (!Array.isArray(list) || !Number.isInteger(index) || index < 0 || index >= list.length || list[index] === null || typeof list[index] !== 'object') return null;
  const row = { ...(list[index] as Record<string, unknown>) };
  if (value === undefined) delete row[parts[2]];
  else row[parts[2]] = value;
  return { [parts[0]]: list.map((r, i) => (i === index ? row : r)) };
}

/** The text an element shows as the editor reads it: text nodes as they are, `<br>` and the start of a block element as a line break. */
export function readText(el: Node): string {
  let out = '';
  const walk = (node: Node) => {
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) out += n.nodeValue ?? '';
      else if (n.nodeType === 1) {
        const tag = (n as Element).localName;
        if (tag === 'br') out += '\n';
        else {
          if ((tag === 'div' || tag === 'p') && out !== '' && !out.endsWith('\n')) out += '\n';
          walk(n);
        }
      }
    }
  };
  walk(el);
  return out;
}

/** The text the person typed as a setting value: `\r\n` is `\n`; a single-line field turns line breaks into spaces; a trailing placeholder line break goes. */
export function cleanText(text: string, multiline: boolean): string {
  let t = text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  if (multiline) return t.endsWith('\n') && !t.endsWith('\n\n') ? t.slice(0, -1) : t;
  t = t.replace(/\s*\n+\s*/g, ' ');
  return t;
}

/** At most `max` code points. */
export function clampText(text: string, max: number | undefined): string {
  if (max === undefined) return text;
  const chars = [...text];
  return chars.length <= max ? text : chars.slice(0, max).join('');
}

/** The counter next to a field with a limit: shown when at most 20 characters or 20 % of the limit are left. */
export function counterOf(text: string, max: number | undefined): { show: boolean; length: number; max: number; remaining: number } | null {
  if (max === undefined) return null;
  const length = codePointLength(text);
  const remaining = max - length;
  return { show: remaining <= 20 || remaining <= max * 0.2, length, max, remaining };
}

/** Whether the settings field is text this editor changes in place. */
export const isInPlaceField = (field: AnyField): boolean => field.type === 'string' || field.type === 'text';
export const limitOf = (field: AnyField): number | undefined => maxLengthOf(field);

/**
 * Which part an element of the page belongs to: `header`, `footer`, `shared`, or null for an element of the page itself. `own` is
 * the id of the part being edited (the part editor): its elements are the editor's own, so they belong to no foreign part.
 */
export function partOf(el: Element, own?: string | null): 'header' | 'footer' | 'shared' | null {
  const root = el.closest('[data-qs-part]');
  if (!root) return null;
  const id = root.getAttribute('data-qs-part') ?? '';
  if (own && id === own) return null;
  if (id === 'builtin-header' || root.localName === 'header') return 'header';
  if (id === 'builtin-footer' || root.localName === 'footer') return 'footer';
  return 'shared';
}

/** The elements that show a text setting of block `blockId` itself (not of a block inside it, none for a shared block or anything in a part). */
export function fieldsOfBlock(doc: Document, blockId: string, own?: string | null): HTMLElement[] {
  const id = blockId.replace(/["\\]/g, '');
  const root = [...doc.querySelectorAll(`[data-block-id="${id}"]`)].find(el => !el.parentElement || !partOf(el.parentElement, own));
  if (!root || root.hasAttribute('data-qs-part')) return [];
  return [...root.querySelectorAll<HTMLElement>('[data-qs-field]')].filter(el => el.closest('[data-block-id]') === root && !partOf(el, own));
}
