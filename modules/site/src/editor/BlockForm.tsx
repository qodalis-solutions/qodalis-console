import { useCallback, useEffect, useId, useMemo, useRef } from 'react';
import type { BlockDefinition } from '@qodalis/site-engine';
import type { BlockNode } from '../api';
import { useI18n } from '../i18n';
import FieldControl from './FieldControl';
import HideOnControl from './HideOnControl';
import { ORDINARY_PAGE, needsEnv, type FieldEnv, type PageInfo } from './fieldEnv';
import type { AnyField } from './fieldValue';

export interface BlockFormProps {
  siteId: string;
  /** The selected block. */
  block: BlockNode;
  /** Its catalogue entry. */
  definition: BlockDefinition;
  /** Validation messages by settings path ('title', 'items[1].title', 'primaryLink.url'), shown under the matching control. */
  errors?: ReadonlyMap<string, string>;
  /** Problems of the block itself (not of one setting), e.g. an item block on an ordinary page. */
  issues?: readonly string[];
  /** The page that holds the block (default: an ordinary page); on an item page the text settings offer "Insert field". */
  page?: PageInfo;
  /** Called with a PARTIAL settings object; a value of `undefined` removes the key. */
  onChange: (patch: Record<string, unknown>) => void;
  onHideOnChange: (hideOn: Array<'mobile' | 'tablet' | 'desktop'>) => void;
  /** Read-only viewer (no site:edit). */
  disabled?: boolean;
}

/** The message of a setting: its own, else the first of a part of it (`itemPage.pageId` under `itemPage`). */
function messageOf(errors: ReadonlyMap<string, string> | undefined, name: string): string | undefined {
  if (!errors) return undefined;
  const own = errors.get(name);
  if (own !== undefined) return own;
  for (const [path, message] of errors) if (path.startsWith(`${name}.`)) return message;
  return undefined;
}

/** The settings form of one block, generated from its catalogue entry. */
export default function BlockForm({ siteId, block, definition, errors, issues, page = ORDINARY_PAGE, onChange, onHideOnChange, disabled }: BlockFormProps) {
  const { t, blockTitle } = useI18n();
  const idBase = useId();
  const onChangeRef = useRef(onChange);
  const hideRef = useRef(onHideOnChange);
  useEffect(() => {
    onChangeRef.current = onChange;
    hideRef.current = onHideOnChange;
  });
  const change = useCallback((name: string, value: unknown) => onChangeRef.current({ [name]: value }), []);
  const env = useMemo<FieldEnv>(() => ({ blockType: definition.type, settings: block.settings, fields: definition.fields as AnyField[], page }), [definition, block.settings, page]);
  const insertFrom = page.kind === 'item' ? page.itemCollection : null;
  const hide = useCallback((hideOn: Array<'mobile' | 'tablet' | 'desktop'>) => hideRef.current(hideOn), []);

  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-sm font-medium text-heading">{blockTitle(definition.type, definition.title)}</h2>
        <p className="text-xs text-subtle">{t(`site.form.category.${definition.category}`)}</p>
      </header>
      {issues && issues.length > 0 && (
        <div role="alert" className="space-y-1 rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
          {issues.map(text => <p key={text} className="break-words">{text}</p>)}
        </div>
      )}
      <div role="group" aria-label={t('site.form.fields')} className="space-y-3">
        {definition.fields.map(field => (
          <FieldControl
            key={field.name}
            siteId={siteId}
            idBase={idBase}
            path={field.name}
            labelPath={`${definition.type}.${field.name}`}
            field={field as AnyField}
            value={block.settings[field.name]}
            error={messageOf(errors, field.name)}
            errors={field.type === 'list' ? errors : undefined}
            onChange={change}
            disabled={disabled}
            env={needsEnv(field as AnyField, definition.type) ? env : undefined}
            insertFrom={insertFrom}
          />
        ))}
      </div>
      <div className="border-t border-border pt-3 space-y-2">
        <h3 className="text-xs font-medium text-heading">{t('site.form.visibility')}</h3>
        <HideOnControl value={block.hideOn} onChange={hide} disabled={disabled} />
      </div>
    </div>
  );
}
