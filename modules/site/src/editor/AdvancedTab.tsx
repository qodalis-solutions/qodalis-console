import { useCallback, useEffect, useId, useMemo, useRef } from 'react';
import type { BlockDefinition } from '@qodalis/site-engine';
import type { BlockNode } from '../api';
import { useI18n } from '../i18n';
import { isAdvancedField, messageOf } from './blockFormModel';
import { hiddenDevices } from './styleModel';
import FieldControl from './FieldControl';
import HideOnControl from './HideOnControl';
import { ORDINARY_PAGE, needsEnv, type FieldEnv, type PageInfo } from './fieldEnv';
import type { AnyField } from './fieldValue';

export interface AdvancedTabProps {
  siteId: string;
  block: BlockNode;
  definition: BlockDefinition;
  errors?: ReadonlyMap<string, string>;
  page?: PageInfo;
  /** Called with a PARTIAL settings object (the anchor). */
  onChange: (patch: Record<string, unknown>) => void;
  onHideOnChange: (hideOn: Array<'mobile' | 'tablet' | 'desktop'>) => void;
  disabled?: boolean;
  /** The right panel shows the block's name and type above the tabs: no header of its own. */
  hideHeader?: boolean;
}

/** The Advanced tab of the right panel: what is not content or look: the block's anchor, where it is hidden, its id and type. */
export default function AdvancedTab({ siteId, block, definition, errors, page = ORDINARY_PAGE, onChange, onHideOnChange, disabled, hideHeader }: AdvancedTabProps) {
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
  const env = useMemo<FieldEnv>(() => ({ blockType: definition.type, settings: block.settings, fields: definition.fields as AnyField[], page }), [definition, block.settings, page]);
  const fields = definition.fields.filter(isAdvancedField);

  return (
    <div className="space-y-4" data-testid="advanced-tab">
      {!hideHeader && (
        <header>
          <h2 className="text-sm font-medium text-heading">{blockTitle(definition.type, definition.title)}</h2>
          <p className="text-xs text-subtle">{t('site.canvas.right.advanced')}</p>
        </header>
      )}
      {fields.length > 0 && (
        <div role="group" aria-label={t('site.form.fields')} className="space-y-3">
          {fields.map(field => (
            <FieldControl
              key={field.name}
              siteId={siteId}
              idBase={idBase}
              path={field.name}
              labelPath={`${definition.type}.${field.name}`}
              field={field as AnyField}
              value={block.settings[field.name]}
              error={messageOf(errors, field.name)}
              onChange={change}
              disabled={disabled}
              env={needsEnv(field as AnyField, definition.type) ? env : undefined}
              insertFrom={null}
            />
          ))}
        </div>
      )}
      <div className={`space-y-2 ${fields.length > 0 ? 'border-t border-border pt-3' : ''}`}>
        <h3 className="text-xs font-medium text-heading">{t('site.form.visibility')}</h3>
        <HideOnControl value={hiddenDevices(block)} onChange={hide} disabled={disabled} />
      </div>
      <dl className="space-y-1 border-t border-border pt-3 text-xs">
        <div className="flex gap-2">
          <dt className="text-muted">{t('site.canvas.advanced.blockId')}</dt>
          <dd className="min-w-0 break-all font-mono text-text" data-testid="block-id">{block.id}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-muted">{t('site.canvas.advanced.blockType')}</dt>
          <dd className="min-w-0 break-all font-mono text-text" data-testid="block-type">{block.type}</dd>
        </div>
      </dl>
    </div>
  );
}
