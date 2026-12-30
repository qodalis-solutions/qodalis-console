// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BLOB_LIMIT, TooLargeToSave, saveToDisk } from './saveToDisk';

afterEach(() => { vi.restoreAllMocks(); delete (window as unknown as Record<string, unknown>).showSaveFilePicker; });

const answer = (text = 'hello') => async () => new Response(text);

describe('saving a download', () => {
  it('streams the body into the file the person chose, never as a Blob', async () => {
    const chunks: Uint8Array[] = [];
    (window as unknown as Record<string, unknown>).showSaveFilePicker = vi.fn(async () => ({
      createWritable: async () => new WritableStream<Uint8Array>({ write: chunk => { chunks.push(chunk); } }),
    }));
    const blob = vi.spyOn(Response.prototype, 'blob');
    const huge = 5 * 1024 * 1024 * 1024;
    expect(await saveToDisk(answer('streamed body'), 'big.bin', huge)).toBe('saved');
    expect(new TextDecoder().decode(chunks[0])).toBe('streamed body');
    expect(blob).not.toHaveBeenCalled();
  });

  it('cancelling the picker is not an error and sends no request', async () => {
    (window as unknown as Record<string, unknown>).showSaveFilePicker = vi.fn(async () => { throw new DOMException('cancelled', 'AbortError'); });
    const request = vi.fn(answer());
    expect(await saveToDisk(request, 'a.txt')).toBe('cancelled');
    expect(request).not.toHaveBeenCalled();
  });

  it('without the API a file up to 200 MiB is saved through a Blob link', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    expect(await saveToDisk(answer(), 'a.txt', 1024)).toBe('saved');
    expect(click).toHaveBeenCalled();
  });

  it('without the API a bigger file is refused before any request, with its size', async () => {
    const request = vi.fn(answer());
    const error = await saveToDisk(request, 'big.bin', BLOB_LIMIT + 1).catch(e => e);
    expect(error).toBeInstanceOf(TooLargeToSave);
    expect(error.size).toBe(BLOB_LIMIT + 1);
    expect(request).not.toHaveBeenCalled();
  });
});
