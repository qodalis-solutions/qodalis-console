import { describe, expect, it } from 'vitest';
import { decodeBase64, hexDump } from './hex';

describe('hexDump', () => {
  it('writes the offset, the bytes and the printable characters', () => {
    expect(hexDump(decodeBase64('SGVsbG8='))).toBe('00000000  48 65 6c 6c 6f                                    |Hello|');
  });

  it('writes 16 bytes a line with a gap in the middle and dots for unprintable bytes', () => {
    const bytes = new Uint8Array(20).map((_, i) => i + 0x30);
    bytes[2] = 0;
    expect(hexDump(bytes)).toBe([
      '00000000  30 31 00 33 34 35 36 37  38 39 3a 3b 3c 3d 3e 3f  |01.34567' + '89:;<=>?|',
      '00000010  40 41 42 43                                       |@ABC|',
    ].join('\n'));
  });

  it('decodes base64 and gives no bytes for text that is not base64', () => {
    expect(Array.from(decodeBase64('AAEC'))).toEqual([0, 1, 2]);
    expect(decodeBase64('***').length).toBe(0);
    expect(hexDump(new Uint8Array(0))).toBe('');
  });
});
