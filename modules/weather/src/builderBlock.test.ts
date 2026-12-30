// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { getSiteBuilderExtensions } from '@qodalis/console-kit';

describe('the Weather block for the site builder', () => {
  it('is registered when the module loads: pack weather, block weather:forecast with a city and units', async () => {
    await import('./index');
    const ext = getSiteBuilderExtensions().find(e => e.pack === 'weather');
    expect(ext?.name).toBe('Weather');
    const block = ext?.blocks.find(b => b.type === 'weather:forecast');
    expect(block?.fields?.map(f => f.name)).toEqual(['city', 'units']);
    expect(block?.fields?.find(f => f.name === 'city')?.required).toBe(true);
    expect(block?.defaults).toEqual({ units: 'metric' });
    expect(block?.script).toBe(true);
  });
});
