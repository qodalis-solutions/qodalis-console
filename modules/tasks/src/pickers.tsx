import { MultiSelect } from '@qodalis/console-kit';
import { usePeopleOptions } from './usePeopleOptions';
import type { Label, Person } from './types';

/** Picks the assignees of a task (or the people of a bulk change). */
export function PeopleSelect({ project, value, chosen, onChange, label, disabled, placeholder, width = 'full' }: {
  project: string;
  value: string[];
  /** The people behind `value`, so their names show before the list loads. */
  chosen?: readonly Person[];
  onChange: (ids: string[], people: Person[]) => void;
  label: string;
  disabled?: boolean;
  placeholder?: string;
  width?: 'full' | 'auto' | 'responsive';
}) {
  const { options, loading, onSearch, byId } = usePeopleOptions(project, chosen ?? []);
  return (
    <MultiSelect<string>
      label={label}
      size="md"
      width={width}
      searchable
      disabled={disabled}
      placeholder={placeholder}
      options={options}
      loading={loading}
      onSearch={onSearch}
      value={value}
      onChange={ids => onChange(ids, ids.map(id => byId.get(id)).filter((p): p is Person => !!p))}
    />
  );
}

/** Picks labels of a project. */
export function LabelSelect({ labels, value, onChange, label, disabled, placeholder, width = 'full' }: {
  labels: readonly Label[];
  value: string[];
  onChange: (ids: string[]) => void;
  label: string;
  disabled?: boolean;
  placeholder?: string;
  width?: 'full' | 'auto' | 'responsive';
}) {
  return (
    <MultiSelect<string>
      label={label}
      size="md"
      width={width}
      disabled={disabled}
      placeholder={placeholder}
      options={labels.map(l => ({ value: l.id, label: l.name }))}
      value={value}
      onChange={onChange}
    />
  );
}
