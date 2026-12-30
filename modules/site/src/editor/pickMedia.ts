import { createElement, useEffect, useRef, useState, type ReactElement } from 'react';
import type { Media } from '../api';
import { FilesPickDialog } from '../mediaFiles';
import { useI18n } from '../i18n';

/**
 * Lets the person choose a file of Files for a picture in the page (the canvas's "replace the picture"): the kit's file picker, then the
 * file is linked to the site. This is the only place that knows how the editor asks for a file. Resolves with the chosen item, or null when the dialog is closed without a choice
 * (or when no `MediaPickerHost` is mounted).
 */
export function pickMedia(kind: 'image'): Promise<Media | null> {
  return host ? host.open(kind) : Promise.resolve(null);
}

interface Host {
  open: (kind: 'image') => Promise<Media | null>;
}
let host: Host | null = null;

/** Mount once in the editor (it needs the Console's providers): it shows the dialog `pickMedia` asks for. */
export function MediaPickerHost({ siteId }: { siteId: string }): ReactElement | null {
  const { t } = useI18n();
  const [request, setRequest] = useState<{ kind: 'image'; done: (m: Media | null) => void } | null>(null);
  const current = useRef<typeof request>(null);
  useEffect(() => {
    const mine: Host = {
      open: kind =>
        new Promise<Media | null>(resolve => {
          // a second request while one is open closes the first without a choice
          current.current?.done(null);
          current.current = { kind, done: resolve };
          setRequest(current.current);
        }),
    };
    host = mine;
    return () => {
      if (host === mine) host = null;
    };
  }, []);
  if (!request) return null;
  const finish = (media: Media | null) => {
    request.done(media);
    setRequest(null);
  };
  return createElement(FilesPickDialog, {
    siteId,
    kind: request.kind,
    title: t('site.canvas.inplace.pickImage'),
    onClose: () => finish(null),
    onLinked: (linked: Media[]) => finish(linked[0] ?? null),
  });
}
