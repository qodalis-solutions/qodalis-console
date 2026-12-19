import { useSyncExternalStore } from 'react';

/** Below the `sm` breakpoint of Tailwind: the list opens as a bottom sheet there. */
export const PHONE_QUERY = '(max-width: 639px)';

const hasMatchMedia = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function';

function subscribe(onChange: () => void): () => void {
  if (!hasMatchMedia()) return () => {};
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener?.('change', onChange);
  return () => query.removeEventListener?.('change', onChange);
}

const snapshot = () => hasMatchMedia() && window.matchMedia(PHONE_QUERY).matches;

/** True on a phone-sized viewport; false where `matchMedia` is missing (jsdom, server). */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
