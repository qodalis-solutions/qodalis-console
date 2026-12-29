import { useEffect, useState } from 'react';
import type { ConsoleTheme } from '@qodalis/console-kit';

const read = (): ConsoleTheme => (document.documentElement.dataset.qdTheme === 'light' ? 'light' : 'dark');

/** The theme the page shows (`data-qd-theme` on the root, set by applyTheme), following its changes. */
export function useDocumentTheme(): ConsoleTheme {
  const [theme, setTheme] = useState<ConsoleTheme>(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-qd-theme'] });
    return () => observer.disconnect();
  }, []);
  return theme;
}
