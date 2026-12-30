import { Select } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { useSiteData } from './data';

/** Picks one form of the site. */
export interface FormPickerProps {
  siteId: string;
  /** A form id, or null. */
  value: string | null;
  onChange: (id: string | null) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

const NONE = '';

/** A select of the site's forms with "None"; a site without forms says so and points to the Forms tab. */
export default function FormPicker({ siteId, value, onChange, label, id, disabled = false, ...aria }: FormPickerProps) {
  const { t } = useI18n();
  const forms = useSiteData('forms', siteId);
  const list = forms.data ?? [];
  const missing = value !== null && forms.data !== null && !list.some(f => f.id === value);
  return (
    <div className="space-y-1">
      <Select<string>
        id={id}
        size="md"
        width="full"
        label={label}
        placeholder={forms.loading && !forms.data ? t('site.picker.form.loading') : undefined}
        value={value ?? NONE}
        disabled={disabled}
        loading={forms.loading && !forms.data}
        aria-invalid={aria['aria-invalid']}
        aria-describedby={aria['aria-describedby']}
        options={[{ value: NONE, label: t('site.picker.form.none') }, ...list.map(f => ({ value: f.id, label: f.name }))]}
        onChange={next => onChange(next === NONE ? null : next)}
      />
      {forms.error != null && !forms.data && <p role="alert" className="text-xs text-error">{t('site.picker.form.loadFailed')}</p>}
      {forms.data && list.length === 0 && <p className="text-xs text-muted">{t('site.picker.form.noForms')}</p>}
      {missing && <p role="alert" className="text-xs text-error">{t('site.picker.form.missing')}</p>}
    </div>
  );
}
