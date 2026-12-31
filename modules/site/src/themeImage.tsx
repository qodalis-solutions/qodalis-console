import { useEffect, useState } from 'react';
import { useConsole } from '@qodalis/console-kit';
import { fetchThemeImage } from './themesApi';
import { safeCover } from './themesView';
import { useI18n } from './i18n';
import { Icon } from './icons';

/** A picture of a theme (its address needs sign-in, so it is read with the Console's own request and shown as a data URL); a quiet placeholder while it loads or when there is none. */
export function ThemeImage({ address, alt = '', className = '' }: { address: string | null; alt?: string; className?: string }) {
  const { t } = useI18n();
  const { fetch } = useConsole();
  // The picture read for an address (null url: it could not be read) and the address whose picture the browser refused to draw
  const [fetched, setFetched] = useState<{ address: string; url: string | null } | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  // An address that comes back is tried again: forget the refusal when the address changes (adjusted while rendering, not in an effect)
  const [shownAddress, setShownAddress] = useState(address);
  if (shownAddress !== address) {
    setShownAddress(address);
    setBroken(null);
  }
  /** An absolute address (a picture of the store itself): shown straight from there when it is https or on this machine, else not at all. */
  const absolute = !!address && /^[a-z][a-z0-9+.-]*:/i.test(address);
  const direct = absolute ? safeCover(address) : null;
  const fetchedHere = !!address && !absolute && fetched?.address === address ? fetched : null;
  const src = fetchedHere?.url ?? null;
  const state: 'loading' | 'ready' | 'none' = !address || absolute ? (direct && broken !== address ? 'ready' : 'none') : broken === address ? 'none' : fetchedHere ? (src ? 'ready' : 'none') : 'loading';
  useEffect(() => {
    if (!address || absolute) return;
    let live = true;
    void fetchThemeImage(fetch, address).then(url => {
      if (live) setFetched({ address, url });
    });
    return () => {
      live = false;
    };
  }, [fetch, address, absolute]);
  // A picture that cannot be shown (a refused address, a broken file) is the placeholder, never the browser's broken-image icon
  const shown = direct ?? src;
  if (state === 'ready' && shown) return <img src={shown} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(address)} className={`bg-control object-cover object-top ${className}`} />;
  return (
    <div role={state === 'loading' ? 'status' : undefined} aria-label={state === 'loading' ? t('site.themes.loading') : undefined} className={`flex items-center justify-center bg-control text-subtle ${state === 'loading' ? 'animate-pulse' : ''} ${className}`}>
      {state === 'none' && <span className="flex flex-col items-center gap-1 text-xs"><Icon name="image" className="h-6 w-6" />{t('site.themes.noCover')}</span>}
    </div>
  );
}
