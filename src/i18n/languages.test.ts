import { describe, expect, it, vi } from 'vitest';
import { createLanguages } from './languages';

describe('languages', () => {
  it('treats English and languages without a loader (dev, tests) as loaded', async () => {
    const languages = createLanguages({});
    expect(languages.isLoaded('en')).toBe(true);
    expect(languages.isLoaded('de')).toBe(true);
    await expect(languages.load('de')).resolves.toBeUndefined();
  });

  it('loads a language once, however often it is asked for', async () => {
    const load = vi.fn(() => Promise.resolve({}));
    const languages = createLanguages({ es: load });
    expect(languages.isLoaded('es')).toBe(false);
    await Promise.all([languages.load('es'), languages.load('es')]);
    await languages.load('es');
    expect(load).toHaveBeenCalledTimes(1);
    expect(languages.isLoaded('es')).toBe(true);
  });

  it('does not ask for English or for a language nobody asked for', () => {
    const es = vi.fn(() => Promise.resolve({}));
    const fr = vi.fn(() => Promise.resolve({}));
    const languages = createLanguages({ es, fr });
    void languages.load('en');
    void languages.load('es');
    expect(fr).not.toHaveBeenCalled();
  });

  it('reports a failed load and tries again the next time', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
    const languages = createLanguages({ es: load });
    await expect(languages.load('es')).rejects.toThrow('offline');
    expect(languages.isLoaded('es')).toBe(false);
    await languages.load('es');
    expect(languages.isLoaded('es')).toBe(true);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
