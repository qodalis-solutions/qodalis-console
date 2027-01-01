import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { moduleConfig, moduleIds } from './vite.module';

const CONFIGS = import.meta.glob<{ default: { important: string } }>('./*/tailwind.config.js', { eager: true });

describe('the id of a module\'s build', () => {
  it.each(Object.keys(CONFIGS))('%s: the id the kit puts in data-qd-ext at run time is the one in the stylesheet\'s selector', path => {
    const dir = path.split('/')[1];
    const ids = moduleIds(resolve(process.cwd(), 'modules', dir));
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(CONFIGS[path].default.important).toContain(`[data-qd-ext="${id}"]`);
    expect([...CONFIGS[path].default.important.matchAll(/data-qd-ext="([^"]+)"/g)].map(m => m[1])).toEqual(ids);
  });

  it('moduleConfig builds for the shared runtime (the plugin with the module\'s ids), with no copy of the kit\'s scope in the bundle', () => {
    const config = moduleConfig({}, resolve(process.cwd(), 'modules/users')) as { plugins: Array<{ name?: string }>; define: Record<string, string>; resolve?: unknown };
    expect(config.plugins.map(p => p.name)).toContain('qd-console-runtime');
    expect(moduleIds(resolve(process.cwd(), 'modules/users'))).toEqual(['users', 'account']);
    expect(config.define).not.toHaveProperty('__QD_HOSTED_EDITOR__');
    expect(config.resolve).toBeUndefined();
  });
});
