import { useCallback, useEffect, useId, useRef } from 'react';
import type { BlockDefinition } from '@qodalis/site-engine';
import type { BlockNode } from '../api';
import { useI18n } from '../i18n';
import FieldControl from './FieldControl';
import HideOnControl from './HideOnControl';
import type { AnyField } from './fieldValue';

export interface BlockFormProps {
  siteId: string;
  /** The selected block. */
  block: BlockNode;
  /** Its catalogue entry. */
  definition: BlockDefinition;
  /** Validation messages by settings path ('title', 'items[1].title', 'primaryLink.url'), shown under the matching control. */
  errors?: ReadonlyMap<string, string>;
  /** Called with a PARTIAL settings object; a value of `undefined` removes the key. */
  onChange: (patch: Record<string, unknown>) => void;
  onHideOnChange: (hideOn: Array<'mobile' | 'tablet' | 'desktop'>) => void;
  /** Read-only viewer (no site:edit). */
  disabled?: boolean;
}

/** The settings form of one block, generated from its catalogue entry. */
export default function BlockForm({ siteId, block, definition, errors, onChange, onHideOnChange, disabled }: BlockFormProps) {
  const { t, blockTitle } = useI18n();
  const idBase = useId();
  const onChangeRef = useRef(onChange);
  const hideRef = useRef(onHideOnChange);
  useEffect(() => {
    onChangeRef.current = onChange;
    hideRef.current = onHideOnChange;
  });
  const change = useCallback((name: string, value: unknown) => onChangeRef.current({ [name]: value }), []);
  const hide = useCallback((hideOn: Array<'mobile' | 'tablet' | 'desktop'>) => hideRef.current(hideOn), []);

  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-sm font-medium text-heading">{blockTitle(definition.type, definition.title)}</h2>
        <p className="text-xs text-subtle">{t(`site.form.category.${definition.category}`)}</p>
      </header>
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
            error={errors?.get(field.name)}
            errors={field.type === 'list' ? errors : undefined}
            onChange={change}
            disabled={disabled}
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
