import { useCallback, useEffect, useRef, useState } from 'react';
import type { Catalog, PageDocument } from '@qodalis/site-engine';
import { useI18n } from '../../i18n';
import { isRequiredIn } from '../fieldEnv';
import { findBlock } from '../model';
import { pickMedia } from '../pickMedia';
import { beginEdit, type EditEnd, type EditSession } from './inlineEdit';
import { counterOf, fieldAt, fieldsOfBlock, isInPlaceField, limitOf, partOf, patchAt, valueAt } from './inplaceModel';

/** A piece of text that is being edited in the page. */
export interface ActiveEdit {
  el: HTMLElement;
  blockId: string;
  path: string;
  /** The field's name for the person. */
  label: string;
  multiline: boolean;
  max?: number;
}
/** The limit counter of the edit (`show`: close enough to the limit to be drawn). */
export interface EditCounter {
  show: boolean;
  length: number;
  max: number;
  remaining: number;
}
/** A short message drawn next to an element of the page. */
export interface Floating {
  el: Element;
  text: string;
}

interface Args {
  frameDoc: Document | null;
  readOnly: boolean;
  page: PageDocument;
  catalog: Catalog;
  pageKind: 'page' | 'item';
  /** The part editor: the id of the part being edited, whose own text and pictures are edited in place (any other part stays foreign). */
  ownPartId?: string | null;
  selectedId: string | null;
  select: (id: string) => void;
  setSettings: (id: string, patch: Record<string, unknown>) => void;
  /** An edit started or ended (the preview does not render into the page while one is active). */
  onEditing?: (active: boolean) => void;
  /** The focus goes back to the canvas (after Enter or Escape). */
  refocus: () => void;
}

const FLOAT_MS = 2800;

/** What the canvas does to edit the text and the pictures of the page in place (see `inlineEdit.ts`). */
export function useInPlaceEdit(args: Args) {
  const { t, fieldLabel } = useI18n();
  const [active, setActive] = useState<ActiveEdit | null>(null);
  const [counter, setCounter] = useState<EditCounter | null>(null);
  const [floating, setFloating] = useState<Floating | null>(null);
  const session = useRef<EditSession | null>(null);
  const live = useRef({ ...args, t, fieldLabel });
  useEffect(() => {
    live.current = { ...args, t, fieldLabel };
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const picking = useRef(false);

  const clearFloating = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setFloating(null);
  }, []);
  const float = useCallback((el: Element, text: string) => {
    if (timer.current) clearTimeout(timer.current);
    setFloating({ el, text });
    timer.current = setTimeout(() => setFloating(null), FLOAT_MS);
  }, []);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  /** What the element would edit (null: it is not editable text of an editable block). */
  const editableAt = useCallback((el: Element | null | undefined) => {
    const L = live.current;
    const fieldEl = el?.closest?.<HTMLElement>('[data-qs-field]');
    if (!fieldEl || L.readOnly || partOf(fieldEl, L.ownPartId)) return null;
    const blockId = fieldEl.closest('[data-block-id]')?.getAttribute('data-block-id');
    const found = blockId ? findBlock(L.page, blockId) : undefined;
    const path = fieldEl.getAttribute('data-qs-field');
    const def = found && L.catalog.blocks.find(b => b.type === found.block.type);
    const res = def && path ? fieldAt(def, path) : null;
    if (!found || !def || !blockId || !path || !res || !isInPlaceField(res.field)) return null;
    const value = valueAt(found.block.settings, path);
    if (value !== undefined && typeof value !== 'string') return null;
    return { el: fieldEl, blockId, path, field: res.field, labelPath: res.labelPath, block: found.block, def };
  }, []);

  /** Starts editing the text of `target` (a `data-qs-field` element, or inside one); `at`: where the caret goes. */
  const start = useCallback((target: Element, at?: { x: number; y: number }): boolean => {
    const L = live.current;
    if (L.readOnly || session.current) return false;
    const part = target.closest('[data-qs-field]') ? partOf(target, L.ownPartId) : null;
    if (part) {
      float(target.closest('[data-qs-field]') ?? target, L.t(`site.canvas.inplace.part.${part}`));
      return false;
    }
    const info = editableAt(target);
    if (!info) return false;
    clearFloating();
    if (info.blockId !== L.selectedId) L.select(info.blockId);
    const multiline = info.field.type === 'text';
    const max = limitOf(info.field);
    const label = L.fieldLabel(info.labelPath, info.field.label);
    const required = isRequiredIn(info.field, { blockType: info.def.type, settings: info.block.settings, fields: info.def.fields as never, page: { kind: L.pageKind, itemCollection: null } });
    const edit: ActiveEdit = { el: info.el, blockId: info.blockId, path: info.path, label, multiline, max };
    session.current = beginEdit(info.el, {
      multiline,
      max,
      required,
      at,
      onInput: text => setCounter(counterOf(text, max)),
      onCommit: value => {
        const now = live.current;
        const block = findBlock(now.page, info.blockId)?.block;
        if (!block) return false;
        const next = value === '' ? undefined : value;
        if (valueAt(block.settings, info.path) === next) return false;
        const patch = patchAt(block.settings, info.path, next);
        if (!patch) return false;
        now.setSettings(info.blockId, patch);
        return true;
      },
      onEnd: (how: EditEnd, viaKey) => {
        session.current = null;
        setActive(null);
        setCounter(null);
        if (how === 'refused') float(info.el, live.current.t('site.canvas.inplace.required', { name: label }));
        live.current.onEditing?.(false);
        if (viaKey) live.current.refocus();
      },
    });
    setActive(edit);
    L.onEditing?.(true);
    return true;
  }, [editableAt, float, clearFloating]);

  /** Enter or F2 on the selected block: edits its text when it has exactly one editable text. */
  const startForSelected = useCallback((): boolean => {
    const L = live.current;
    if (!L.frameDoc || !L.selectedId || L.readOnly || session.current) return false;
    const fields = fieldsOfBlock(L.frameDoc, L.selectedId, L.ownPartId).filter(el => editableAt(el));
    return fields.length === 1 ? start(fields[0]) : false;
  }, [editableAt, start]);

  /** Whether the selected block has text to edit in place (for the hint). */
  const hasText = useCallback((id: string | null): boolean => {
    const L = live.current;
    return !!id && !!L.frameDoc && !L.readOnly && fieldsOfBlock(L.frameDoc, id, L.ownPartId).some(el => editableAt(el));
  }, [editableAt]);

  /** A click on the picture of the selected block: the person chooses another one. */
  const replacePicture = useCallback((img: Element): boolean => {
    const L = live.current;
    const path = img.getAttribute('data-qs-media');
    const blockId = img.closest('[data-block-id]')?.getAttribute('data-block-id');
    if (!path || !blockId || L.readOnly || partOf(img, L.ownPartId) || picking.current) return false;
    const found = findBlock(L.page, blockId);
    const def = found && L.catalog.blocks.find(b => b.type === found.block.type);
    const res = def ? fieldAt(def, path) : null;
    if (!found || !res || res.field.type !== 'media') return false;
    picking.current = true;
    void pickMedia('image')
      .then(item => {
        if (!item) return;
        const block = findBlock(live.current.page, blockId)?.block;
        const patch = block && patchAt(block.settings, path, item.id);
        if (block && patch && valueAt(block.settings, path) !== item.id) live.current.setSettings(blockId, patch);
      })
      .finally(() => {
        picking.current = false;
      });
    return true;
  }, []);

  /** Escape from outside and the end of the canvas: the edit ends without a change. */
  const cancel = useCallback(() => session.current?.end('cancel'), []);
  // the page changed under the edit (the document was replaced): the edit is over
  useEffect(() => () => session.current?.end('cancel'), [args.frameDoc]);

  return { active, counter, floating, clearFloating, editableAt, start, startForSelected, hasText, replacePicture, cancel, isEditing: () => session.current !== null };
}
