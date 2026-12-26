/**
 * Shared `Intl` formatters. Constructing one is expensive (milliseconds in some browsers), so anything called per
 * point, label or tick takes its formatter from here: one instance per locale and options.
 */
const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

const keyOf = (locale: string | undefined, options: object | undefined) => `${locale ?? ''}|${options ? JSON.stringify(options) : ''}`;

/** The number formatter of the locale and options, built once. */
export function numberFormat(locale?: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = keyOf(locale, options);
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    numberFormats.set(key, format);
  }
  return format;
}

/** The date formatter of the locale and options, built once. Throws, as the constructor does, for options the browser refuses (nothing is cached then). */
export function dateFormat(locale?: string, options?: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = keyOf(locale, options);
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    dateFormats.set(key, format);
  }
  return format;
}
