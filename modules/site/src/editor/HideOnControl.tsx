import { memo, useId } from 'react';
import { Checkbox } from '@qodalis/console-kit';
import { useI18n } from '../i18n';

type Device = 'mobile' | 'tablet' | 'desktop';
const DEVICES: Device[] = ['mobile', 'tablet', 'desktop'];

/** "Hide on" checkboxes of a block: the screens the block is not shown on. */
function HideOnControl({ value, onChange, disabled }: { value: readonly Device[] | undefined; onChange: (hideOn: Device[]) => void; disabled?: boolean }) {
  const { t } = useI18n();
  const id = useId();
  const current = value ?? [];
  return (
    <fieldset className="space-y-2" aria-describedby={`${id}-hint`}>
      <legend className="text-xs text-muted">{t('site.form.hideOn')}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {DEVICES.map(device => (
          <Checkbox
            key={device}
            checked={current.includes(device)}
            disabled={disabled}
            label={t(`site.form.device.${device}`)}
            onChange={on => onChange(DEVICES.filter(d => (d === device ? on : current.includes(d))))}
          />
        ))}
      </div>
      <p id={`${id}-hint`} className="text-xs text-subtle">{t('site.form.hideOnHint')}</p>
    </fieldset>
  );
}

export default memo(HideOnControl);
