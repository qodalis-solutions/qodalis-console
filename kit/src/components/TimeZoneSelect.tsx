import { useMemo, useState } from 'react';
import { useKitText } from '../i18n/text';
import { Select, type SelectItem, type SelectOption, type SelectProps } from './Select';
import { browserTimeZone, formatUtcOffset, listTimeZones, timeZoneKeywords, utcOffsetMinutes } from './timeZones';

export type TimeZoneSelectProps = Omit<SelectProps<string>, 'options' | 'value' | 'onChange' | 'onClear' | 'onCreate' | 'isCreatable' | 'onSearch' | 'loading'> & {
  /** The IANA name (`Europe/Bucharest`), or `''` / null for none. A name the browser's list lacks (an alias) is kept and shown as it is. */
  value: string | null;
  /** The chosen name; `''` when cleared. */
  onChange: (value: string) => void;
  /** An × to clear the choice, which stands for UTC (default true). */
  clearable?: boolean;
};

const optionOf = (zone: string, at: Date): SelectOption => {
  const offset = utcOffsetMinutes(zone, at);
  return { value: zone, label: offset === null ? zone : `${zone} (${formatUtcOffset(offset)})`, keywords: timeZoneKeywords(zone), mono: false };
};

/**
 * Picks an IANA time zone from a searchable list of the browser's zones, each with its current UTC offset
 * (`Europe/Bucharest (UTC+2)`). The browser's own zone comes first; empty means UTC, the default. Type to filter by
 * name or city (`bucharest`, `new york`). Not tied to the server, so it works anywhere.
 */
export function TimeZoneSelect({ value, onChange, clearable = true, placeholder, ...rest }: TimeZoneSelectProps) {
  const { t } = useKitText();
  // Offsets as of when the field appeared
  const [now] = useState(() => new Date());
  const options = useMemo<SelectItem[]>(() => {
    const at = now;
    const own = browserTimeZone();
    const zones = listTimeZones();
    const ownKnown = own !== undefined && zones.includes(own);
    const items: SelectItem[] = [];
    if (ownKnown) items.push({ label: t('timeZoneYours'), options: [optionOf(own, at)] });
    items.push({ label: t('timeZoneAll'), options: zones.filter(z => !(ownKnown && z === own)).map(z => optionOf(z, at)) });
    return items;
  }, [now, t]);
  const current = value === '' || value === undefined ? null : value;
  return (
    <Select
      searchable
      {...rest}
      options={options}
      placeholder={placeholder ?? t('timeZoneDefault')}
      value={current}
      onChange={onChange}
      onClear={clearable ? () => onChange('') : undefined}
    />
  );
}
