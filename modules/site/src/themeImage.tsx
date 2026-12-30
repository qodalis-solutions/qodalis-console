import { useEffect, useState } from 'react';
import { useConsole } from '@qodalis/console-kit';
import { fetchThemeImage } from './themesApi';
import { useI18n } from './i18n';
import { Icon } from './icons';

/** A picture of a theme (its address needs sign-in, so it is read with the Console's own request and shown as a data URL); a quiet placeholder while it loads or when there is none. */
export function ThemeImage({ address, alt = '', className = '' }: { address: string | null; alt?: string; className?: string }) {
  const { t } = useI18n();
  const { fetch } = useConsole();
  const [src, setSrc] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'none'>(address ? 'loading' : 'none');
  useEffect(() => {
    let live = true;
    setSrc(null);
    if (!address) {
      setState('none');
      return;
    }
    setState('loading');
    void fetchThemeImage(fetch, address).then(url => {
      if (!live) return;
      setSrc(url);
      setState(url ? 'ready' : 'none');
    });
    return () => {
      live = false;
    };
  }, [fetch, address]);
  if (state === 'ready' && src) return <img src={src} alt={alt} loading="lazy" className={`bg-control object-cover object-top ${className}`} />;
  return (
    <div role={state === 'loading' ? 'status' : undefined} aria-label={state === 'loading' ? t('site.themes.loading') : undefined} className={`flex items-center justify-center bg-control/60 text-subtle ${state === 'loading' ? 'animate-pulse' : ''} ${className}`}>
      {state === 'none' && <span className="flex flex-col items-center gap-1 text-xs"><Icon name="image" className="h-6 w-6" />{t('site.themes.noCover')}</span>}
    </div>
  );
}
