import { Select } from '@qodalis/console-kit';
import type { CollectionFieldType } from '../api';
import { useI18n } from '../i18n';
import { useSiteData } from './data';

/** Picks one field of a collection. */
export interface DataFieldPickerProps {
  siteId: string;
  /** The collection the field belongs to (`<source>/<collection>`); null until one is chosen. */
  collection: string | null;
  /** Only fields of these types are offered. */
  fieldTypes?: readonly CollectionFieldType[];
  /** A field name, or null. */
  value: string | null;
  onChange: (name: string | null) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  required?: boolean;
  /** An error message is shown under the control: red border. */
  invalid?: boolean;
  'aria-describedby'?: string;
}

const NONE = '';

/**
 * A select of the fields of a collection, each as `label (type)`, limited to `fieldTypes`; disabled with a hint until a collection
 * is chosen. A stored name that is not (or no longer) a usable field stays visible as an invalid option.
 */
export default function DataFieldPicker({ siteId, collection, fieldTypes, value, onChange, label, id, disabled = false, required = false, invalid, ...aria }: DataFieldPickerProps) {
  const { t } = useI18n();
  const collections = useSiteData('collections', siteId);
  const found = collection ? collections.data?.find(c => c.id === collection) : undefined;
  const fields = (found?.fields ?? []).filter(f => !fieldTypes || fieldTypes.includes(f.type));
  const typeName = (type: CollectionFieldType) => t(`site.picker.datafield.type.${type}`);
  const unknown = value !== null && value !== '' && !!found && !fields.some(f => f.name === value);
  const waiting = collection !== null && collections.loading && !collections.data;
  const options = [
    ...(required ? [] : [{ value: NONE, label: t('site.form.select.none') }]),
    ...fields.map(f => ({ value: f.name, label: `${f.label || f.name} (${typeName(f.type)})`, keywords: f.name })),
    ...(unknown ? [{ value: value as string, label: `${value} (${t('site.picker.datafield.invalid')})` }] : []),
  ];
  const hint = collection === null
    ? t('site.picker.datafield.chooseCollection')
    : collections.data && !found
      ? t('site.picker.datafield.collectionMissing')
      : found && fields.length === 0
        ? t('site.picker.datafield.noFields')
        : null;
  return (
    <div className="space-y-1">
      <Select<string>
        id={id}
        size="md"
        width="full"
        searchable={options.length > 7}
        label={label}
        placeholder={waiting ? t('site.picker.datafield.loading') : t('site.form.select.choose')}
        value={value === null || value === '' ? (required ? null : NONE) : value}
        disabled={disabled || !found}
        loading={waiting}
        required={required}
        invalid={invalid || unknown || undefined}
        aria-describedby={aria['aria-describedby']}
        options={options}
        onChange={next => onChange(next === NONE ? null : next)}
      />
      {hint && !disabled && <p className="text-xs text-muted">{hint}</p>}
      {unknown && <p role="alert" className="text-xs text-error">{t('site.picker.datafield.unknown', { name: value as string })}</p>}
    </div>
  );
}
