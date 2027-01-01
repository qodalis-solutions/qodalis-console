import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadExtension } from './loadExtension';
import { ensureRuntime } from '../../runtime/loadRuntime';

vi.mock('../../runtime/loadRuntime', () => ({ ensureRuntime: vi.fn() }));

const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;

beforeEach(() => {
  vi.mocked(ensureRuntime).mockReset();
});

describe('loadExtension', () => {
  it('provides the runtime before it imports the module, so a module built for it finds React and the kit', async () => {
    const order: string[] = [];
    let release: () => void = () => {};
    vi.mocked(ensureRuntime).mockImplementation(
      () =>
        new Promise<void>(resolve => {
          release = () => {
            order.push('runtime');
            resolve();
          };
        }),
    );
    (globalThis as Record<string, unknown>).__qdOrder = order;
    const loading = loadExtension(moduleUrl('globalThis.__qdOrder.push("module"); export default { mount() {} };'));
    await new Promise(resolve => setTimeout(resolve, 20));
    // the module is not imported while the runtime is still on its way
    expect(order).toEqual([]);
    release();
    const extension = await loading;
    expect(order).toEqual(['runtime', 'module']);
    expect(typeof extension.mount).toBe('function');
    delete (globalThis as Record<string, unknown>).__qdOrder;
  });

  it('shows the module\'s own failure (a Console too old for it) as the error', async () => {
    vi.mocked(ensureRuntime).mockResolvedValue();
    await expect(loadExtension(moduleUrl('throw new Error("This page needs Qodalis Console 3.7.0 or newer.");'))).rejects.toThrow(
      'This page needs Qodalis Console 3.7.0 or newer.',
    );
  });

  it('does not import the module when the runtime could not be provided', async () => {
    vi.mocked(ensureRuntime).mockRejectedValue(new Error('chunk failed'));
    await expect(loadExtension(moduleUrl('export default { mount() {} };'))).rejects.toThrow('chunk failed');
  });

  it('still takes a module that bundles its own React and kit: it never reads the registry', async () => {
    vi.mocked(ensureRuntime).mockResolvedValue();
    const extension = await loadExtension(moduleUrl('export const extension = { mount() { return () => {}; } };'));
    expect(typeof extension.mount).toBe('function');
  });
});
