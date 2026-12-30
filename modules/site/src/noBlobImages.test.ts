// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A server's Console policy may refuse `blob:` addresses for images, so previews fall back to `data:` URLs. The one place that tries an object
 * URL first is the upload dialog's thumbnail (it falls back to a data URL when the image does not load).
 */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'test' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe('no blob: addresses for images', () => {
  const files = sources(__dirname);

  it('makes no object URL (downloads go through the kit, previews use data: URLs), except the upload thumbnail', () => {
    const users = files.filter(f => !f.endsWith('mediaUpload.tsx') &&  /createObjectURL|['"`]blob:/.test(readFileSync(f, 'utf8').split('\n').filter(l => !/^\s*(\/\*|\*|\/\/)/.test(l)).join('\n')));
    expect(users.map(f => f.replace(`${__dirname}/`, ''))).toEqual([]);
  });

  it('previews uploaded images as data: URLs', async () => {
    const { readDataUrl } = await import('./mediaView');
    const url = await readDataUrl(new File(['x'], 'a.png', { type: 'image/png' }));
    expect(url?.startsWith('data:')).toBe(true);
  });
});
