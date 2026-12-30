import { Select } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { useSiteData } from './data';

/** Picks one collection the site may use. */
export interface CollectionPickerProps {
  siteId: string;
  /** `<source>/<collection>`, or null. */
  value: string | null;
  onChange: (id: string | null) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  required?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

/**
 * A searchable select of the collections the site may use (label, source and number of fields); a site that is allowed none
 * says so and points to the Data tab. A stored collection the site may not use any more stays in the list, marked.
 */
export default function CollectionPicker({ siteId, value, onChange, label, id, disabled = false, required, ...aria }: CollectionPickerProps) {
  const { t } = useI18n();
  const collections = useSiteData('collections', siteId);
  const list = collections.data ?? [];
  const missing = value !== null && value !== '' && collections.data !== null && !list.some(c => c.id === value);
  const options = [
    ...list.map(c => ({ value: c.id, label: c.label, description: t('site.picker.collection.meta', { source: c.source, count: c.fields.length }), keywords: c.id })),
    ...(missing ? [{ value: value as string, label: value as string, description: t('site.picker.collection.notAllowed') }] : []),
  ];
  const none = collections.data !== null && list.length === 0;
  return (
    <div className="space-y-1">
      <Select<string>
        id={id}
        size="md"
        width="full"
        searchable
        label={label}
        placeholder={collections.loading && !collections.data ? t('site.picker.collection.loading') : t('site.picker.collection.choose')}
        value={value === '' ? null : value}
        disabled={disabled || none}
        loading={collections.loading && !collections.data}
        required={required}
        invalid={missing || undefined}
        aria-invalid={aria['aria-invalid'] ?? (missing || undefined)}
        aria-describedby={aria['aria-describedby']}
        options={options}
        onChange={next => onChange(next)}
      />
      {collections.error != null && !collections.data && <p role="alert" className="text-xs text-error">{t('site.picker.collection.loadFailed')}</p>}
      {none && (
        <p className="text-xs text-muted">
          {t('site.picker.collection.none')} {t('site.picker.collection.noneHint')}
        </p>
      )}
      {missing && <p role="alert" className="text-xs text-error">{t('site.picker.collection.missing')}</p>}
    </div>
  );
}
