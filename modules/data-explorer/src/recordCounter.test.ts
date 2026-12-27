import { describe, expect, it } from 'vitest';
import { countRecordsIn, recordCounter, type ExportFormat } from './recordCounter';

const enc = new TextEncoder();
/** The bytes of `text` cut into pieces of `size` bytes. */
const pieces = (text: string, size: number): Uint8Array[] => {
  const bytes = enc.encode(text);
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.slice(i, i + size));
  return out;
};
const count = (format: ExportFormat, text: string, size = 1 << 20) => countRecordsIn(format, pieces(text, size));

describe('recordCounter', () => {
  it('counts CSV records without the header, with a quoted newline and quotes', () => {
    expect(count('csv', 'id,note\r\n1,"line one\nline two"\r\n2,"say ""hi"""\r\n3,plain\r\n')).toBe(3);
  });
  it('csv: no trailing newline, only a header, empty, blank lines', () => {
    expect(count('csv', 'a\n1\n2')).toBe(2);
    expect(count('csv', 'a\n')).toBe(0);
    expect(count('csv', '')).toBe(0);
    expect(count('csv', 'a\n\n1\n\n')).toBe(1);
  });
  it('json counts the elements of the top-level array, ndjson the non-empty lines', () => {
    expect(count('json', '[{"a":1},{"a":"x\\ny"},{}]')).toBe(3);
    expect(count('json', '[]')).toBe(0);
    expect(count('json', '[ ]')).toBe(0);
    expect(count('json', 'not json')).toBe(0);
    expect(count('json', '[1,[2,3],"a,b]",{"k":[4,5]}]')).toBe(4);
    expect(count('ndjson', '{"a":1}\n\n{"a":2}\n')).toBe(2);
    expect(count('ndjson', '{"a":1}\n   \n{"a":2}')).toBe(2);
  });
  it('gives the same count wherever the chunks are cut (inside quotes, escapes, CRLF and multi-byte characters)', () => {
    const csv = 'id,note\r\n1,"line one\nline ""two"" é€😀"\r\n2,"x"\r\n3,plain 😀';
    const json = '[{"a":"q\\"uote]"},{"b":"é€😀,\\\\"},[1,2],"s"]';
    const nd = '{"a":"é"}\n\n{"b":"😀"}\n{"c":1}';
    for (let size = 1; size <= 9; size++) {
      expect(count('csv', csv, size)).toBe(3);
      expect(count('json', json, size)).toBe(4);
      expect(count('ndjson', nd, size)).toBe(3);
    }
  });
  it('keeps no text: a counter is small state, fed chunk by chunk', () => {
    const counter = recordCounter('csv');
    counter.push(enc.encode('a\n1\n'));
    counter.push(enc.encode('2\n'));
    expect(counter.end()).toBe(2);
  });
});
