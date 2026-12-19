import { Listbox } from './select/Listbox';
import type { MultiSelectProps, SelectProps } from './select/types';

export type {
  SelectOption, SelectGroup, SelectItem, SelectProps, MultiSelectProps, SelectSize, SelectWidth,
} from './select/types';

/**
 * A themed dropdown for one value: an ARIA combobox (`role="combobox"` on the button) with a listbox rendered at the
 * end of the page (tables and dialogs do not clip it), below the button or above it when there is no room below; on a
 * phone it is a bottom sheet. The `md` size looks like the kit's text inputs.
 *
 * - Options and groups (`{ label, options }`, sticky headers), icons, descriptions, disabled options.
 * - A search field above 7 options (accents and case ignored, matches label, description and value, highlighted), or
 *   server-side with `onSearch` and `loading`.
 * - `onCreate` adds an "Add “text”" row; a value no option has still shows with its raw text.
 * - Keyboard: arrows, Home/End, type-ahead, Enter or Space to choose, Escape (search text first) or Tab to close.
 */
export function Select<V extends string>(props: SelectProps<V>) {
  const { value, onChange, onClear, ...rest } = props;
  return (
    <Listbox
      {...rest}
      multiple={false}
      selected={value === null ? [] : [value]}
      onSelect={onChange}
      onClear={onClear}
    />
  );
}

/**
 * Like Select, for several values: checkboxes in the list, the selection as removable chips in the field, "Select all"
 * and "Select none" actions, `max`; the list stays open while picking.
 */
export function MultiSelect<V extends string>(props: MultiSelectProps<V>) {
  const { value, onChange, clearable, ...rest } = props;
  return (
    <Listbox
      {...rest}
      multiple
      selected={value}
      onSelectMany={onChange}
      onClear={clearable ? () => onChange([]) : undefined}
    />
  );
}

export default Select;
