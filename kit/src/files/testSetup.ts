import { vi } from 'vitest';

/** jsdom has no object URLs and no layout: what the file components need of them in tests. */
export function stubBrowser() {
  let n = 0;
  if (!URL.createObjectURL) URL.createObjectURL = () => `blob:test/${++n}`;
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:test/${++n}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
}
