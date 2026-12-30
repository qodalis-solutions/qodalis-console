import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from './errors';
import { messages } from './messages';

const en = (messages.site as unknown as Record<string, Record<string, string>>).en;

describe('the friendly error texts', () => {
  it('has an English text for every code', () => {
    for (const code of ERROR_CODES) expect(en[`errors.${code}`], code).toBeTruthy();
  });

  it('has no text for a code that is not listed', () => {
    const keys = Object.keys(en).filter(k => k.startsWith('errors.')).map(k => k.slice('errors.'.length));
    expect(keys.sort()).toEqual([...ERROR_CODES].sort());
  });
});
