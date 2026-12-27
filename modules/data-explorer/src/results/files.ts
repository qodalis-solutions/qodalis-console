const pad = (n: number) => String(n).padStart(2, '0');

/** `yyyyMMdd-HHmmss` in the reader's time zone. */
export function stamp(date = new Date()): string {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
