import { useCallback, useEffect, useId, useMemo, useRef } from 'react';
import type { ComponentType } from 'react';
import type { BlockDefinition } from '@qodalis/site-engine';
import type { SiteBuilderInspectorProps } from '@qodalis/console-kit';
import type { BlockNode } from '../api';
import { useI18n } from '../i18n';
import { isAdvancedField, messageOf } from './blockFormModel';
import FieldControl from './FieldControl';
import { ActionTargetContext } from './actionTarget';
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
  /** Read-only viewer (no site:edit). */
  disabled?: boolean;
  /** A component from another plugin's Console module that replaces the generated fields of this block. */
  inspector?: ComponentType<SiteBuilderInspectorProps>;
  /** The right panel shows the block's name and type above the tabs: no header of its own. */
  hideHeader?: boolean;
  /** The block is in a part (header, footer, shared block), not a page: "Do something" is not offered there. */
  noActions?: boolean;
}

/** The content form of one block, generated from its catalogue entry (the anchor is in the Advanced tab, the look in Style). */
export default function BlockForm({ siteId, block, definition, errors, issues, page = ORDINARY_PAGE, onChange, disabled, hideHeader, noActions, inspector: Inspector }: BlockFormProps) {
  const { t, blockTitle } = useI18n();
  const idBase = useId();
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  const change = useCallback((name: string, value: unknown) => onChangeRef.current({ [name]: value }), []);
  const env = useMemo<FieldEnv>(() => ({ blockType: definition.type, settings: block.settings, fields: definition.fields as AnyField[], page }), [definition, block.settings, page]);
  const insertFrom = page.kind === 'item' ? page.itemCollection : null;

  const target = useMemo(() => (!noActions && page.id ? { pageId: page.id, blockId: block.id, settings: block.settings } : null), [noActions, page.id, block.id, block.settings]);
  return (
    <ActionTargetContext.Provider value={target}>
    <div className="space-y-4">
      {!hideHeader && (
        <header>
          <h2 className="text-sm font-medium text-heading">{blockTitle(definition.type, definition.title)}</h2>
          <p className="text-xs text-subtle">{t(`site.form.category.${definition.category}`)}</p>
        </header>
      )}
      {issues && issues.length > 0 && (
        <div role="alert" className="space-y-1 rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
          {issues.map(text => <p key={text} className="break-words">{text}</p>)}
        </div>
      )}
      {Inspector ? (
        <div role="group" aria-label={t('site.form.fields')} data-custom-inspector>
          <Inspector siteId={siteId} blockType={definition.type} settings={block.settings} onChange={onChange} disabled={disabled} />
        </div>
      ) : (
      <div role="group" aria-label={t('site.form.fields')} className="space-y-3">
        {definition.fields.filter(field => !isAdvancedField(field) && !field.deprecated).map(field => (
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
      )}
    </div>
    </ActionTargetContext.Provider>
  );
}
