/** Readable on the light and the dark theme; the container name picks one. */
const PALETTE = [
  'text-sky-600 dark:text-sky-400',
  'text-emerald-600 dark:text-emerald-400',
  'text-amber-600 dark:text-amber-400',
  'text-fuchsia-600 dark:text-fuchsia-400',
  'text-cyan-600 dark:text-cyan-400',
  'text-rose-600 dark:text-rose-400',
  'text-lime-600 dark:text-lime-400',
  'text-violet-600 dark:text-violet-400',
];

/** A stable colour class per container name (a string hash into the palette). */
export function containerColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}
