import { useEffect } from 'react';
import { useOptionalConsole } from './defineExtension';

/**
 * Tells the Console that the page has unsaved changes while `unsaved`: the Console then asks before the person navigates away
 * inside it (menu, links, `navigate`) and, as the page does itself, before the tab closes. Without a Console (or an older one) it
 * does nothing.
 */
export function useUnsavedChanges(unsaved: boolean): void {
  const context = useOptionalConsole();
  const set = context?.setUnsavedChanges;
  useEffect(() => {
    if (!unsaved || !set) return;
    set(true);
    return () => set(false);
  }, [unsaved, set]);
}
