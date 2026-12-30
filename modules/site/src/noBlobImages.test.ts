// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The Console's CSP (`img-src 'self' data: https://cdn.jsdelivr.net`, `frame-src 'none'`) refuses `blob:` addresses for images. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'test' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe('no blob: addresses for images', () => {
  const files = sources(__dirname);

  it('makes no object URL (downloads go through the kit, previews use data: URLs)', () => {
    const users = files.filter(f => /createObjectURL|['"`]blob:/.test(readFileSync(f, 'utf8').split('\n').filter(l => !/^\s*(\/\*|\*|\/\/)/.test(l)).join('\n')));
    expect(users.map(f => f.replace(`${__dirname}/`, ''))).toEqual([]);
  });

  it('previews uploaded images as data: URLs', async () => {
    const { readDataUrl } = await import('./mediaView');
    const url = await readDataUrl(new File(['x'], 'a.png', { type: 'image/png' }));
    expect(url?.startsWith('data:')).toBe(true);
  });
});
