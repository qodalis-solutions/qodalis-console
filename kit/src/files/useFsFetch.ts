import { useOptionalConsole } from '../extension/defineExtension';
import type { FsFetch, FsUpload } from './types';

/** The fetch the file components talk to the server with: the one passed in, else the Console's (inside an extension). */
export function useFsFetch(override?: FsFetch): FsFetch {
  const context = useOptionalConsole();
  const found = override ?? context?.fetch;
  if (!found) throw new Error('The file components need a `fetch` outside a Console extension');
  return found;
}

/**
 * The upload the file components send forms with: the Console's (XHR, with the bytes sent), else `fetch` (no progress: it
 * only reports the whole file when it is done). With a `fetch` passed in, that one is used.
 */
export function useFsUpload(fetch: FsFetch, overridden = false): FsUpload {
  const context = useOptionalConsole();
  if (!overridden && context?.upload) return context.upload.bind(context) as FsUpload;
  return async (path, body, options) => fetch(path, { method: 'POST', body, signal: options?.signal });
}
