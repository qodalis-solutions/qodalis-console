import { useMemo } from 'react';
import { useKitText } from '../i18n/text';
import { MultiSelect, Select, type MultiSelectProps, type SelectOption, type SelectProps } from './Select';

type Shared = {
  /** The values that exist already (groups, tags, lanes…): the list to choose from. A chosen value that is not in it is shown as it is. */
  existing: readonly string[];
};

const optionsOf = (existing: readonly string[], chosen: readonly string[]): SelectOption[] => {
  const seen = new Set<string>();
  const out: SelectOption[] = [];
  for (const value of [...existing, ...chosen]) {
    const text = value.trim();
    if (text === '' || seen.has(text)) continue;
    seen.add(text);
    out.push({ value: text, label: text });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
};

export type CreatableSelectProps = Shared & Omit<SelectProps<string>, 'options' | 'value' | 'onChange' | 'onClear' | 'onCreate'> & {
  /** `''` for none. */
  value: string;
  /** The chosen or added text; `''` when cleared. */
  onChange: (value: string) => void;
  /** An × to clear the choice (default true). */
  clearable?: boolean;
};

/**
 * One value from a searchable list of the existing ones, or a new one: when the typed text matches none, an
 * "Add “text”" row takes it. For a group, category or lane, where a bare text input would invite typos. A value
 * the list lacks is shown as it is; the list is sorted and de-duplicated.
 */
export function CreatableSelect({ existing, value, onChange, clearable = true, placeholder, ...rest }: CreatableSelectProps) {
  const { t } = useKitText();
  const options = useMemo(() => optionsOf(existing, value ? [value] : []), [existing, value]);
  return (
    <Select
      searchable
      {...rest}
      options={options}
      placeholder={placeholder ?? t('creatablePlaceholder')}
      value={value === '' ? null : value}
      onChange={onChange}
      onClear={clearable ? () => onChange('') : undefined}
      onCreate={text => text.trim()}
    />
  );
}

export type CreatableMultiSelectProps = Shared & Omit<MultiSelectProps<string>, 'options' | 'onCreate'>;

/** Several values (tags): the existing ones to choose from, new ones added by typing; pasting `a, b` adds both. */
export function CreatableMultiSelect({ existing, value, placeholder, ...rest }: CreatableMultiSelectProps) {
  const { t } = useKitText();
  const options = useMemo(() => optionsOf(existing, value), [existing, value]);
  return (
    <MultiSelect
      searchable
      clearable
      {...rest}
      options={options}
      placeholder={placeholder ?? t('creatablePlaceholder')}
      value={value}
      onCreate={text => text.trim()}
    />
  );
}
