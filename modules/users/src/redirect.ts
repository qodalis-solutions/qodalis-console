import { withoutIdentityParams } from '@qodalis/console-kit';

/**
 * Leaves the Console for the server's sign-in route (which redirects to the provider). A function of its own so a
 * test can see where the browser would go.
 */
export function goTo(url: string): void {
  window.location.assign(url);
}

/** This page as the root-relative path the server returns to after linking (no fragment, no callback parameters). */
export function thisPage(): string {
  const { pathname, search } = window.location;
  const query = withoutIdentityParams(new URLSearchParams(search)).toString();
  return `${pathname}${query ? `?${query}` : ''}`;
}
