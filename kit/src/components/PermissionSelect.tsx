import { useMemo } from 'react';
import { usePermissionCatalog, type CliPermission } from '../hooks/usePermissionCatalog';
import { useKitText } from '../i18n/text';
import { MultiSelect, Select, type MultiSelectProps, type SelectGroup, type SelectItem, type SelectOption, type SelectProps } from './Select';

import { isPermissionName } from './permissionName';

interface CatalogOptions {
  /** Every catalog entry (needs `users:read`) instead of the permissions the user holds. */
  all?: boolean;
  /** Also accept `*` and `prefix:*` when adding a value by hand. */
  allowWildcard?: boolean;
}

function usePermissionItems(selected: readonly string[], multiple: boolean, { all, allowWildcard = false }: CatalogOptions) {
  const catalog = usePermissionCatalog({ all });
  const { t } = useKitText();
  const { entries, loading } = catalog;
  const names = useMemo(() => new Set(entries.map(e => e.name.toLowerCase())), [entries]);
  const unknown = useMemo(() => (loading ? [] : [...new Set(selected)].filter(v => !names.has(v.toLowerCase()))), [selected, names, loading]);

  const options = useMemo<SelectItem[]>(() => {
    const groups = new Map<string, SelectOption[]>();
    for (const entry of entries) {
      const list = groups.get(entry.group) ?? [];
      list.push(permissionOption(entry));
      groups.set(entry.group, list);
    }
    const items: SelectItem[] = [...groups].map(([label, list]): SelectGroup => ({ label, options: list }));
    if (unknown.length > 0) {
      items.push({
        label: t('permissionUnknownGroup'),
        options: unknown.map(value => ({
          value,
          label: value,
          description: t('permissionUnknown'),
          icon: <span aria-hidden title={t('permissionUnknown')}>⚠</span>,
        })),
      });
    }
    return items;
  }, [entries, unknown, t]);

  const normalize = (text: string) => text.trim().toLowerCase();
  return {
    catalog,
    options,
    placeholder: t(catalog.available || loading ? (multiple ? 'permissionsPlaceholder' : 'permissionPlaceholder') : 'permissionTypePlaceholder'),
    isCreatable: (text: string) => isPermissionName(normalize(text), allowWildcard) && !names.has(normalize(text)),
    onCreate: (text: string) => {
      const value = normalize(text);
      return isPermissionName(value, allowWildcard) ? value : undefined;
    },
  };
}

function permissionOption(entry: CliPermission): SelectOption {
  return { value: entry.name, label: entry.description || entry.name, description: entry.name, mono: true };
}

type Shared = 'options' | 'onCreate' | 'isCreatable' | 'loading' | 'onSearch';

export type PermissionSelectProps = Omit<SelectProps<string>, Shared | 'value' | 'onChange' | 'onClear'> & CatalogOptions & {
  /** The permission, or `''` / null for none. */
  value: string | null;
  /** The chosen permission; `''` when cleared. */
  onChange: (value: string) => void;
  /** An × to clear the choice (default true). */
  clearable?: boolean;
};

/**
 * Picks one permission from the server's catalog (`GET /api/v1/qcli/permissions`), grouped as the server groups them:
 * the description as the label, the name in monospace under it, searchable by both. A value the catalog lacks shows as
 * an "unknown permission"; a well-formed name typed in the search field can be added. Inside an extension only.
 */
export function PermissionSelect({ value, onChange, clearable = true, all, allowWildcard, placeholder, ...rest }: PermissionSelectProps) {
  const current = value === '' || value === undefined ? null : value;
  const picker = usePermissionItems(current === null ? [] : [current], false, { all, allowWildcard });
  return (
    <Select
      searchable
      {...rest}
      options={picker.options}
      placeholder={placeholder ?? picker.placeholder}
      loading={picker.catalog.loading}
      value={current}
      onChange={onChange}
      onClear={clearable ? () => onChange('') : undefined}
      onCreate={picker.onCreate}
      isCreatable={picker.isCreatable}
    />
  );
}

export type PermissionMultiSelectProps = Omit<MultiSelectProps<string>, Shared> & CatalogOptions;

/** Like {@link PermissionSelect}, for several permissions (chips in the field, checkboxes in the list). */
export function PermissionMultiSelect({ value, all, allowWildcard, placeholder, ...rest }: PermissionMultiSelectProps) {
  const picker = usePermissionItems(value, true, { all, allowWildcard });
  return (
    <MultiSelect
      searchable
      {...rest}
      options={picker.options}
      placeholder={placeholder ?? picker.placeholder}
      loading={picker.catalog.loading}
      value={value}
      onCreate={picker.onCreate}
      isCreatable={picker.isCreatable}
    />
  );
}
