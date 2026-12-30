import { useCallback, useEffect, useRef, useState } from 'react';
import { errorCode, uploadOne, useFsUpload, validName, type FsConflict, type FsFetch } from '@qodalis/console-kit';

export type UploadStatus = 'waiting' | 'active' | 'done' | 'failed' | 'skipped' | 'cancelled';

export interface UploadJob {
  id: number;
  name: string;
  /** Where the file goes inside the folder (a dropped folder's structure), `''` for a single file. */
  relativePath: string;
  folder: string;
  size: number;
  status: UploadStatus;
  /** Why it failed or was skipped. */
  message?: string;
  /** Where it was stored (a renamed file gets another name). */
  path?: string;
  /** Bytes sent so far (with an `upload` from the Console; otherwise it jumps from 0 to the whole file). */
  loaded?: number;
}

export interface DroppedFile {
  file: File;
  relativePath: string;
}

export type ConflictChoice = 'replace' | 'rename' | 'skip';

export interface ConflictPrompt {
  /** The name that is taken, with its folder inside the upload. */
  name: string;
  resolve: (answer: { choice: ConflictChoice; all: boolean }) => void;
}

const CONCURRENT = 3;

/**
 * The upload queue: every file is its own request (so each has its own result), three at a time, in the order they were added. A
 * name that is taken (409 `exists`) asks the person once: replace, keep both (rename) or skip, and for every other conflict of the
 * batch when they say so. A failure of one file never stops the others. `onSettled` runs when the queue empties.
 */
export function useUploads(fetch: FsFetch, onSettled: (paths: string[]) => void, onProgress?: () => void) {
  const sendForm = useFsUpload(fetch);
  const [jobs, setJobs] = useState<UploadJob[]>([]);
  const [prompt, setPrompt] = useState<ConflictPrompt | null>(null);
  const state = useRef({
    files: new Map<number, File>(),
    controllers: new Map<number, AbortController>(),
    running: 0,
    next: 1,
    policy: null as ConflictChoice | null,
    asking: Promise.resolve(),
    stored: [] as string[],
    queue: [] as UploadJob[],
  });
  // Leaving the page (or signing out, which unmounts it) stops what is waiting and what is on its way
  useEffect(() => {
    const running = state.current;
    return () => {
      running.queue = [];
      for (const controller of running.controllers.values()) controller.abort();
    };
  }, []);
  const settled = useRef(onSettled);
  const progress = useRef(onProgress);
  useEffect(() => { settled.current = onSettled; progress.current = onProgress; });

  const patch = useCallback((id: number, change: Partial<UploadJob>) => setJobs(prev => prev.map(j => (j.id === id ? { ...j, ...change } : j))), []);

  const ask = useCallback((name: string) => {
    const run = state.current.asking.then(() => new Promise<{ choice: ConflictChoice; all: boolean }>(resolve => {
      // Answered for the whole batch while this one waited
      if (state.current.policy) return resolve({ choice: state.current.policy, all: true });
      setPrompt({ name, resolve: answer => { setPrompt(null); resolve(answer); } });
    }));
    state.current.asking = run.then(() => undefined);
    return run;
  }, []);

  const pump = useCallback(() => {
    const s = state.current;
    while (s.running < CONCURRENT && s.queue.length > 0) {
      const job = s.queue.shift()!;
      const file = s.files.get(job.id);
      if (!file) continue;
      s.running++;
      const controller = new AbortController();
      s.controllers.set(job.id, controller);
      patch(job.id, { status: 'active' });
      void (async () => {
        let conflict: FsConflict = s.policy === 'replace' ? 'replace' : s.policy === 'rename' ? 'rename' : 'fail';
        try {
          if (s.policy === 'skip') throw Object.assign(new Error('skip'), { skip: true });
          for (;;) {
            try {
              const result = await uploadOne(fetch, job.folder, file, { conflict, relativePath: job.relativePath || undefined, signal: controller.signal, upload: sendForm, onProgress: loaded => patch(job.id, { loaded }) });
              const stored = result.path ?? `${job.folder.replace(/\/$/, '')}/${job.relativePath || file.name}`;
              s.stored.push(stored);
              patch(job.id, { status: 'done', path: stored });
              break;
            } catch (error) {
              if (errorCode(error) !== 'exists' || conflict !== 'fail') throw error;
              const answer = await ask(job.relativePath || file.name);
              if (answer.all) s.policy = answer.choice;
              if (answer.choice === 'skip') throw Object.assign(new Error('skip'), { skip: true });
              conflict = answer.choice;
            }
          }
        } catch (error) {
          if ((error as { skip?: boolean }).skip) patch(job.id, { status: 'skipped' });
          else if (controller.signal.aborted) patch(job.id, { status: 'cancelled' });
          else patch(job.id, { status: 'failed', message: error instanceof Error ? error.message : String(error) });
        } finally {
          s.running--;
          s.controllers.delete(job.id);
          s.files.delete(job.id);
          progress.current?.();
          if (s.queue.length > 0) pump();
          else if (s.running === 0) {
            const stored = s.stored;
            s.stored = [];
            s.policy = null;
            settled.current(stored);
          }
        }
      })();
    }
  }, [fetch, sendForm, patch, ask]);

  const add = useCallback((dropped: readonly DroppedFile[], folder: string) => {
    if (dropped.length === 0) return;
    const s = state.current;
    const created: UploadJob[] = dropped.map(({ file, relativePath }) => {
      const id = s.next++;
      s.files.set(id, file);
      const bad = !validName(file.name);
      return { id, name: file.name, relativePath: relativePath === file.name ? '' : relativePath, folder, size: file.size, status: bad ? 'failed' : 'waiting', message: bad ? 'invalid_name' : undefined } satisfies UploadJob;
    });
    for (const job of created) if (job.status === 'failed') s.files.delete(job.id);
    setJobs(prev => [...prev, ...created]);
    s.queue.push(...created.filter(j => j.status === 'waiting'));
    pump();
  }, [pump]);

  const cancel = useCallback((id: number) => {
    const s = state.current;
    if (s.controllers.has(id)) s.controllers.get(id)!.abort();
    else if (s.files.delete(id)) {
      s.queue = s.queue.filter(j => j.id !== id);
      patch(id, { status: 'cancelled' });
    }
  }, [patch]);

  const cancelAll = useCallback(() => {
    const s = state.current;
    for (const controller of s.controllers.values()) controller.abort();
    const waiting = new Set(s.queue.map(j => j.id));
    for (const id of waiting) s.files.delete(id);
    s.queue = [];
    setJobs(prev => prev.map(j => (waiting.has(j.id) ? { ...j, status: 'cancelled' } : j)));
  }, []);

  const clearFinished = useCallback(() => setJobs(prev => prev.filter(j => j.status === 'waiting' || j.status === 'active')), []);

  return { jobs, prompt, add, cancel, cancelAll, clearFinished };
}

/** The files of a file input; a folder chosen with `webkitdirectory` keeps its structure in `webkitRelativePath`. */
export function filesFromInput(list: FileList | null): DroppedFile[] {
  return Array.from(list ?? []).map(file => ({ file, relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name }));
}

interface FsEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (ok: (file: File) => void, fail: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (ok: (entries: FsEntryLike[]) => void, fail: (e: unknown) => void) => void };
}

async function walk(entry: FsEntryLike, prefix: string, out: DroppedFile[]): Promise<void> {
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((ok, fail) => entry.file!(ok, fail));
    out.push({ file, relativePath: `${prefix}${file.name}` });
  } else if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    // readEntries answers in chunks until it gives an empty one
    for (;;) {
      const batch = await new Promise<FsEntryLike[]>((ok, fail) => reader.readEntries(ok, fail));
      if (batch.length === 0) break;
      for (const child of batch) await walk(child, `${prefix}${entry.name}/`, out);
    }
  }
}

/** The files of a drop with the structure of the folders dropped (the entries are read before the event ends: browsers clear them after). */
export async function filesFromDrop(data: DataTransfer): Promise<DroppedFile[]> {
  const items = Array.from(data.items ?? []);
  const entries = items.map(item => (item as DataTransferItem & { webkitGetAsEntry?: () => FsEntryLike | null }).webkitGetAsEntry?.() ?? null);
  const out: DroppedFile[] = [];
  if (entries.length > 0 && entries.every(e => e !== null)) {
    for (const entry of entries as FsEntryLike[]) await walk(entry, '', out);
    return out;
  }
  return Array.from(data.files).map(file => ({ file, relativePath: file.name }));
}
