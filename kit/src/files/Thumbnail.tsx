import { useEffect, useRef, useState } from 'react';
import { FileIcon } from './FileIcon';
import { fetchFileBlob } from './api';
import { useFileUrl } from './tickets';
import { useOptionalConsole } from '../extension/defineExtension';
import { kindOf } from './kinds';
import type { FsEntry, FsFetch } from './types';

/** Bigger pictures are not downloaded for a thumbnail: the server has no resizing route (variants are a later feature). */
const MAX_THUMBNAIL_BYTES = 6 * 1024 * 1024;
const CACHE_LIMIT = 300;
const CONCURRENT = 4;

const cache = new Map<string, string>();
let cacheUser: string | undefined;

/** The pictures kept belong to one person: another one signing in on the page starts with none. */
export function scopeThumbnailCache(user: string) {
  if (cacheUser !== undefined && cacheUser !== user) {
    for (const url of cache.values()) URL.revokeObjectURL(url);
    cache.clear();
  }
  cacheUser = user;
}
const waiting: Array<() => void> = [];
let running = 0;

function schedule<T>(job: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      running++;
      job().then(resolve, reject).finally(() => {
        running--;
        waiting.shift()?.();
      });
    };
    if (running < CONCURRENT) start();
    else waiting.push(start);
  });
}

function remember(key: string, url: string) {
  cache.set(key, url);
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value as string;
    URL.revokeObjectURL(cache.get(oldest)!);
    cache.delete(oldest);
  }
}

/** Whether the entry gets a picture instead of an icon. */
export function hasThumbnail(entry: Pick<FsEntry, 'name' | 'type' | 'mime' | 'size'>): boolean {
  return kindOf(entry) === 'image' && entry.size <= MAX_THUMBNAIL_BYTES;
}

/**
 * The picture of an image file, loaded through the download route (`inline=1`, with the Console's credentials) only when it
 * scrolls into view, at most four at a time, and kept (by path and etag) until it leaves a 300-picture cache. SVG is only ever
 * drawn through `<img>`. Anything else, a failure included, shows the icon of its kind.
 */
export function Thumbnail({ entry, fetch, className = '', iconSize = 28 }: { entry: FsEntry; fetch: FsFetch; className?: string; iconSize?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const key = `${entry.path}\u0000${entry.etag ?? entry.modified}`;
  const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(null);
  // Without IntersectionObserver (old browsers, jsdom) the picture loads at once
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined');
  const user = useOptionalConsole()?.user.id ?? '';
  scopeThumbnailCache(user);
  const wanted = hasThumbnail(entry);
  // With download tickets the browser loads (and lazy-loads) the picture itself; without them it goes through fetch into a Blob
  const { url: ticketed, renew } = useFileUrl(fetch, wanted ? entry.path : null);
  const [broken, setBroken] = useState<{ key: string; retried: boolean; failed: boolean } | null>(null);
  const failedHere = broken?.key === key && broken.failed;
  const direct = typeof ticketed === 'string' && !failedHere;
  const src = direct ? ticketed : cache.get(key) ?? (loaded?.key === key ? loaded.url : null);

  useEffect(() => {
    if (!wanted || src || visible || ticketed !== null || !host.current) return;
    const observer = new IntersectionObserver(found => {
      if (found.some(f => f.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '200px' });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [wanted, src, visible, ticketed]);

  useEffect(() => {
    if (!wanted || !visible || ticketed !== null || cache.has(key)) return;
    let stale = false;
    const controller = new AbortController();
    schedule(() => (stale ? Promise.resolve(null) : fetchFileBlob(fetch, entry.path, { inline: true, signal: controller.signal }))).then(
      blob => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        remember(key, url);
        if (!stale) setLoaded({ key, url });
      },
      () => { /* the icon stays */ },
    );
    return () => {
      stale = true;
      controller.abort();
    };
  }, [wanted, visible, key, fetch, entry.path, ticketed]);

  return (
    <div ref={host} className={`flex items-center justify-center overflow-hidden bg-control ${className}`}>
      {src
        ? (
          <img
            src={src}
            alt=""
            loading="lazy"
            draggable={false}
            className="w-full h-full object-cover"
            onError={direct ? () => {
              // The ticket may have expired: one fresh one, then the icon
              if (broken?.key === key && broken.retried) setBroken({ key, retried: true, failed: true });
              else { setBroken({ key, retried: true, failed: false }); void renew(); }
            } : undefined}
          />
        )
        : <FileIcon kind={kindOf(entry)} size={iconSize} />}
    </div>
  );
}
