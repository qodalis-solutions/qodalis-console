import { useEffect, useState } from 'react';
import type { ConsoleTheme } from '@qodalis/cli-server-dashboard-kit';

const read = (): ConsoleTheme => (document.documentElement.dataset.qcliTheme === 'light' ? 'light' : 'dark');

/** The theme the page shows (`data-qcli-theme` on the root, set by applyTheme), following its changes. */
export function useDocumentTheme(): ConsoleTheme {
  const [theme, setTheme] = useState<ConsoleTheme>(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-qcli-theme'] });
    return () => observer.disconnect();
  }, []);
  return theme;
}
