import { useState, type ReactNode } from 'react';
import { Select, Switch } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { useSiteData } from '../pickers/data';
import { TextDialog } from '../TextsTab';
import { BUTTON } from '../ui';
import { boundText } from '../textsView';

/**
 * "Use a site text" under a text field: the field then shows a named text of the site (`{ bind: { text: name } }`) instead of its own words. On, the field is a choice of the site's texts,
 * the text's current value (read-only, it is edited in one place for every page), "Edit text" and "Create new text". Off, the field keeps the words the text had.
 */
export function BindToggle({ siteId, id, value, disabled, canEdit, onChange, plainFrom, children }: {
  siteId: string;
  id: string;
  value: unknown;
  disabled?: boolean;
  /** `site:edit`: may create and change texts. */
  canEdit: boolean;
  onChange: (value: unknown) => void;
  /** What a field that stops using a text keeps: the text's value when it fits the field, else nothing. */
  plainFrom: (text: string) => string | undefined;
  /** The field's own control, shown while no text is used. */
  children: ReactNode;
}) {
  const { t } = useI18n();
  const texts = useSiteData('texts', siteId);
  const name = boundText(value);
  // "on" before a text is picked is a local state: the document has no binding yet
  const [choosing, setChoosing] = useState(false);
  const [dialog, setDialog] = useState<{ edit: string | null } | null>(null);
  const list = texts.data ?? [];
  const current = name ? list.find(x => x.name === name) : undefined;
  const on = name !== null || choosing;

  const toggle = (next: boolean) => {
    if (next) {
      setChoosing(true);
      if (list.length === 0 && canEdit) setDialog({ edit: null });
      return;
    }
    setChoosing(false);
    onChange(current ? plainFrom(current.value) : undefined);
  };

  return (
    <>
      {!on && children}
      <div className="pt-1"><Switch id={`${id}-bind`} checked={on} disabled={disabled} label={t('site.texts.use')} onChange={toggle} /></div>
      {on && (
        <div className="space-y-2 rounded-lg border border-border bg-control/40 p-2" data-testid="bound-text">
          <Select<string>
            id={id}
            size="md"
            width="full"
            label={t('site.texts.pick')}
            placeholder={texts.loading && !texts.data ? t('site.texts.loading') : t('site.texts.choose')}
            value={name}
            disabled={disabled}
            loading={texts.loading && !texts.data}
            options={[...list.map(x => ({ value: x.name, label: x.name })), ...(name && !current && texts.data ? [{ value: name, label: name }] : [])]}
            onChange={next => { setChoosing(false); onChange({ bind: { text: next } }); }}
          />
          {name && current && (
            <p className="whitespace-pre-wrap break-words rounded bg-surface px-2 py-1.5 text-xs text-text" data-testid="bound-value">{current.value || t('site.texts.emptyValue')}</p>
          )}
          {name && texts.data && !current && <p role="alert" className="text-xs text-error">{t('site.texts.missing', { name })}</p>}
          {texts.error != null && !texts.data && <p role="alert" className="text-xs text-error">{t('site.texts.loadFailed')}</p>}
          {canEdit && !disabled && (
            <div className="flex flex-wrap gap-2">
              {current && <button type="button" className={BUTTON} onClick={() => setDialog({ edit: current.name })}>{t('site.texts.editText')}</button>}
              <button type="button" className={BUTTON} onClick={() => setDialog({ edit: null })}>{t('site.texts.createNew')}</button>
            </div>
          )}
        </div>
      )}
      {dialog && (
        <TextDialog
          siteId={siteId}
          text={dialog.edit ? list.find(x => x.name === dialog.edit) ?? null : null}
          existing={list.map(x => x.name)}
          onClose={() => { setDialog(null); if (name === null && list.length === 0) setChoosing(false); }}
          onSaved={saved => {
            setDialog(null);
            texts.refresh();
            if (!dialog.edit) { setChoosing(false); onChange({ bind: { text: saved.name } }); }
          }}
        />
      )}
    </>
  );
}
