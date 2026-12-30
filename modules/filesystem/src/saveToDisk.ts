/** A file bigger than this is not collected in memory as a Blob when the browser cannot stream to disk. */
export const BLOB_LIMIT = 200 * 1024 * 1024;

/** The browser cannot stream this to disk and it is too big to hold in memory: the person uses another way to get it. */
export class TooLargeToSave extends Error {
  constructor(public size: number) {
    super('too large to save here');
  }
}

interface SaveHandle {
  createWritable(): Promise<WritableStream<Uint8Array> & { write?: unknown }>;
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Saves what `request` answers. With the File System Access API (`showSaveFilePicker`: Chrome, Edge) the body is streamed to the
 * chosen file, so a file of any size never sits in memory; the picker opens first, inside the click. Without it the answer is collected as
 * a Blob, which is refused above {@link BLOB_LIMIT} when the size is known. Cancelling the picker is not an error.
 */
export async function saveToDisk(request: () => Promise<Response>, name: string, size?: number): Promise<'saved' | 'cancelled'> {
  const picker = (window as unknown as { showSaveFilePicker?: (options: { suggestedName: string }) => Promise<SaveHandle> }).showSaveFilePicker;
  if (typeof picker === 'function') {
    let handle: SaveHandle;
    try {
      handle = await picker.call(window, { suggestedName: name });
    } catch (error) {
      if ((error as { name?: string }).name === 'AbortError') return 'cancelled';
      throw error;
    }
    const res = await request();
    const writable = await handle.createWritable();
    if (res.body) await res.body.pipeTo(writable as WritableStream<Uint8Array>);
    else {
      const sink = writable as unknown as { write(chunk: Blob): Promise<void>; close(): Promise<void> };
      await sink.write(await res.blob());
      await sink.close();
    }
    return 'saved';
  }
  if (size !== undefined && size > BLOB_LIMIT) throw new TooLargeToSave(size);
  saveBlob(await (await request()).blob(), name);
  return 'saved';
}
