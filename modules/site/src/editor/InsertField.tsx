import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { DropdownMenu, type DropdownMenuItem } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { useSiteData } from '../pickers/data';
import { insertToken, tokenOf } from './insertToken';

export interface InsertFieldProps {
  siteId: string;
  /** The collection (`<source>/<collection>`) whose fields are offered: the item page's. */
  collection: string;
  /** The input or textarea the token goes into (its caret says where). */
  target: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  /** The current value of the control (it is controlled). */
  value: string;
  /** Called with the text after the insert. */
  onInsert: (next: string) => void;
  /** The name of the setting, for the accessible name of the button. */
  name: string;
}

/**
 * "Insert field": a small menu of the collection's fields (a date also as `{{name|date}}`) that puts `{{name}}` into the text
 * control at its caret (the DOM keeps the selection when the control loses the focus), then puts the focus and the caret back
 * after the token.
 */
export default function InsertField({ siteId, collection, target, value, onInsert, name }: InsertFieldProps) {
  const { t } = useI18n();
  const collections = useSiteData('collections', siteId);
  const fields = collections.data?.find(c => c.id === collection)?.fields ?? [];
  const pending = useRef<number | null>(null);
  const [tick, setTick] = useState(0);

  // The new value is in the control by now: focus it and put the caret after the token
  useLayoutEffect(() => {
    const caret = pending.current;
    if (caret === null) return;
    pending.current = null;
    const el = target.current;
    if (el) {
      el.focus();
      el.setSelectionRange(caret, caret);
    }
  }, [tick, target]);

  const insert = (token: string) => {
    const el = target.current;
    const next = insertToken(value, el ? el.selectionStart : null, el ? el.selectionEnd : null, token);
    onInsert(next.value);
    pending.current = next.caret;
    setTick(n => n + 1);
  };

  const items: DropdownMenuItem[] = fields.flatMap(f => {
    const label = f.label || f.name;
    const plain: DropdownMenuItem = { key: f.name, label, title: tokenOf(f.name), onSelect: () => insert(tokenOf(f.name)) };
    return f.type === 'date'
      ? [plain, { key: `${f.name}|date`, label: t('site.insert.asDate', { label }), title: tokenOf(f.name, 'date'), onSelect: () => insert(tokenOf(f.name, 'date')) }]
      : [plain];
  });

  return (
    <DropdownMenu
      items={items}
      align="end"
      label={t('site.insert.label', { name })}
      disabled={items.length === 0}
      buttonClassName="rounded px-1.5 py-0.5 text-xs text-accent hover:underline disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span aria-hidden>{'{{ }} '}</span>{t('site.insert.button')}
    </DropdownMenu>
  );
}
