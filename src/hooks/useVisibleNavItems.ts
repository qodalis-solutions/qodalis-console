import { useMemo } from 'react';
import { useExtensions } from '../context/ExtensionsContext';
import { useI18n } from '../i18n';
import { cliHasPermission } from '@qodalis/cli-core';
import { useCacheSupport } from './useCacheSupport';
import { navItems, permittedNavItems, withExtensions, type NavItem } from '../components/navItems';

/**
 * The Console's own pages the user may open (their `permission`, when set, is held; on a server without sessions
 * every one) with the extensions the user may open (plugins' pages, e.g. jobs, audit). Pages an administrator hid from
 * the menu (`menu: false`) are left out unless `includeHidden` (the command palette).
 */
export function useVisibleNavItems({ includeHidden = false }: { includeHidden?: boolean } = {}): NavItem[] {
  const { extensions, permissions, loading } = useExtensions();
  const { locale } = useI18n();
  // The Cache page needs a server that has the cache API
  const cache = useCacheSupport(!loading && cliHasPermission(permissions, 'cache:read'));
  return useMemo(
    // Until the session is read, only the pages everyone may open: a gated link appears rather than vanishes
    () => withExtensions(permittedNavItems(navItems, loading ? [] : permissions).filter(item => item.path !== '/cache' || cache), extensions, locale, includeHidden),
    [extensions, permissions, loading, locale, includeHidden, cache],
  );
}
