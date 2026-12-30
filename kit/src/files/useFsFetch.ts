import { useOptionalConsole } from '../extension/defineExtension';
import type { FsFetch } from './types';

/** The fetch the file components talk to the server with: the one passed in, else the Console's (inside an extension). */
export function useFsFetch(override?: FsFetch): FsFetch {
  const context = useOptionalConsole();
  const found = override ?? context?.fetch;
  if (!found) throw new Error('The file components need a `fetch` outside a Console extension');
  return found;
}
