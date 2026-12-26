import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { moduleConfig, moduleDefine } from './vite.module';

const CONFIGS = import.meta.glob<{ default: { important: string } }>('./*/tailwind.config.js', { eager: true });

describe('the id of a module\'s build', () => {
  it.each(Object.keys(CONFIGS))('%s: the id the kit puts in data-qcli-ext at run time is the one in the stylesheet\'s selector', path => {
    const dir = path.split('/')[1];
    const ids = JSON.parse(moduleDefine(resolve(process.cwd(), 'modules', dir)).__QCLI_EXTENSION_IDS__) as string[];
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(CONFIGS[path].default.important).toContain(`[data-qcli-ext="${id}"]`);
    expect([...CONFIGS[path].default.important.matchAll(/data-qcli-ext="([^"]+)"/g)].map(m => m[1])).toEqual(ids);
  });

  it('moduleConfig defines it in the bundle', () => {
    const config = moduleConfig({}, resolve(process.cwd(), 'modules/users')) as { define: Record<string, string> };
    expect(JSON.parse(config.define.__QCLI_EXTENSION_IDS__)).toEqual(['users', 'account']);
  });
});
