import { useEffect, useState } from 'react';
import type { PageContextValue } from '@qodalis/console-kit';
import { clearPageContext, setPageContext } from '../pages/extension/pageContextStore';

/**
 * What a page of the Console itself shows (a plugin's details), for the assistant as `usePageContext` does for an
 * extension's page: published while the page is mounted and the value is set, compared by content.
 */
export function useConsolePageContext(value: PageContextValue | undefined): void {
  const [owner] = useState(() => Symbol('console-page'));
  const key = value ? JSON.stringify(value) : '';
  useEffect(() => {
    if (!key) return;
    setPageContext(owner, JSON.parse(key) as PageContextValue);
    return () => clearPageContext(owner);
  }, [owner, key]);
}
