import type { ReactNode } from 'react';

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  /** A second, smaller line under the label (also searched). */
  description?: string;
  /** Shown before the label (a color dot, an icon). */
  icon?: ReactNode;
  /** Shows `description` in a monospace font (a technical name under a human label). */
  mono?: boolean;
  /** Extra text the search matches (not shown): alternative spellings of the label. */
  keywords?: string;
  disabled?: boolean;
}

/** A titled run of options; the list shows the title as a sticky header. */
export interface SelectGroup<V extends string = string> {
  label: string;
  options: readonly SelectOption<V>[];
}

/** What `options` takes: plain options and groups, mixed. */
export type SelectItem<V extends string = string> = SelectOption<V> | SelectGroup<V>;

export type SelectSize = 'sm' | 'md';
export type SelectWidth = 'responsive' | 'full' | 'auto';

export interface BaseProps<V extends string> {
  options: readonly SelectItem<V>[];
  /**
   * Accessible name. Leave it out when a `<label>` wraps the select or points at its `id`; the trigger is a button,
   * so either names it.
   */
  label?: string;
  /** The id of the trigger button (a `<label htmlFor>` points at it). */
  id?: string;
  /** Shown while nothing is selected. */
  placeholder?: string;
  /** A search field above the options; by default for lists of more than 7 (and with `onSearch`). */
  searchable?: boolean;
  disabled?: boolean;
  /** `sm`: the compact filter controls (default); `md`: form fields, looking like the kit's text inputs. */
  size?: SelectSize;
  /** `responsive` (default): full width on phones, from `sm` up as wide as its label; `full`; `auto`: as wide as its label. */
  width?: SelectWidth;
  className?: string;
  /** Shows a spinner row in the list (options on their way). */
  loading?: boolean;
  /**
   * Server-side search: called (debounced 250 ms) with the typed text, and the list then shows `options` as given,
   * without filtering them again. Called with `''` when the list closes.
   */
  onSearch?: (text: string) => void;
  /** Makes it creatable: typing text no option is named like adds an "Add “text”" row. Return the new value to pick it. */
  onCreate?: (text: string) => V | void;
  /** With `onCreate`: text this refuses gets no "Add" row (the text is trimmed first). */
  isCreatable?: (text: string) => boolean;
  /** Red border and `aria-invalid`. */
  invalid?: boolean;
  'aria-invalid'?: boolean | 'true' | 'false';
  'aria-describedby'?: string;
  /** Adds hidden inputs with the value(s), so a plain `<form>` submits them. */
  name?: string;
  /** Focus left the trigger and the list (the list is closed by then). */
  onBlur?: () => void;
  /** `aria-required` (nothing is enforced). */
  required?: boolean;
}

export interface SelectProps<V extends string> extends BaseProps<V> {
  value: V | null;
  onChange: (value: V) => void;
  /** Makes it clearable: a clear button while a value is selected. */
  onClear?: () => void;
}

export interface MultiSelectProps<V extends string> extends BaseProps<V> {
  value: readonly V[];
  onChange: (value: V[]) => void;
  /** A clear button while values are selected (selects none). */
  clearable?: boolean;
  /** Selected values shown as chips in the field before the rest is counted (default 2). */
  maxChips?: number;
  /** At most this many values; at the limit the other options are disabled and a hint is shown. */
  max?: number;
  /**
   * With `onCreate`: pasting text with several parts into the search field picks or creates one value per part
   * (trimmed, no empties or duplicates; an option named like a part is picked, not created). Default
   * `/[,;\n\r]+/`; `false` turns it off.
   */
  splitOnPaste?: RegExp | false;
}
