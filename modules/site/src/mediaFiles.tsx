import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { FilePicker, FormDialog, custom, useApi, useAsync, useConsole, useForm, type PickedFile, type PickerKind } from '@qodalis/console-kit';
import { errorBody, getSite, linkMedia, type Media } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { MAX_ALT, altProblem, isImageType } from './mediaView';
import { invalidateSiteData, useSiteData } from './pickers/data';
import { INPUT } from './ui';

/** The folder holding a path (`/a/b.png` -> `/a`), or null at the top. */
export const folderOf = (path: string): string | null => {
  const at = path.lastIndexOf('/');
  return at > 0 ? path.slice(0, at) : null;
};

/** The server asked for the alt text of an image (the first time a file is linked). */
const needsAlt = (err: unknown) => {
  const body = errorBody(err);
  return body?.status === 400 && (body.field === 'alt' || body.code === 'alt');
};

/** Asks for the alt text of one image that is being linked: Save stays disabled until it is valid. */
function AltDialog({ file, onDone }: { file: PickedFile; onDone: (alt: { alt: string; decorative: boolean } | null) => void }) {
  const { t } = useI18n();
  const form = useForm<{ alt: string; decorative: boolean }>({
    initial: { alt: '', decorative: false },
    rules: { alt: custom<string, { alt: string; decorative: boolean }>((alt, values) => (values.decorative ? null : altProblem(alt, 'image/') ? t('site.media.upload.altRequired') : [...alt.trim()].length > MAX_ALT ? t('site.media.upload.altLong', { max: MAX_ALT }) : null)) },
  });
  return (
    <FormDialog
      title={t('site.files.altTitle', { name: file.name })}
      form={form}
      onSubmit={v => onDone({ alt: v.decorative ? '' : v.alt.trim(), decorative: v.decorative })}
      onClose={() => onDone(null)}
      labels={{ alt: t('site.media.alt') }}
      submitLabel={t('site.files.altSubmit')}
    >
      <p className="text-xs text-muted">{t('site.media.upload.hint')}</p>
      <input
        aria-label={t('site.media.upload.altFor', { name: file.name })}
        placeholder={t('site.media.upload.altPlaceholder')}
        value={form.values.alt}
        disabled={form.values.decorative}
        onChange={e => form.setValue('alt', e.target.value)}
        className={INPUT}
        autoComplete="off"
        autoFocus
      />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.values.decorative} onChange={e => form.setValues({ alt: e.target.checked ? '' : form.values.alt, decorative: e.target.checked })} />
        {t('site.media.decorative')}
      </label>
    </FormDialog>
  );
}

/**
 * Links files of Files to the site, one request each (the same file again gives the same item): an image without an item yet asks for its
 * alt text first. Failures are shown in plain words and the other files still go in. Returns the linked items; `dialog` must be rendered.
 */
export function useLinkFiles(siteId: string): { link: (files: readonly PickedFile[]) => Promise<Media[]>; dialog: ReactNode } {
  const api = useApi();
  const { notify } = useConsole();
  const errorText = useErrorText();
  const [asking, setAsking] = useState<{ file: PickedFile; done: (alt: { alt: string; decorative: boolean } | null) => void } | null>(null);

  const link = useCallback(
    async (files: readonly PickedFile[]) => {
      const linked: Media[] = [];
      for (const file of files) {
        try {
          try {
            linked.push(await linkMedia(api, siteId, { path: file.path }));
          } catch (err) {
            if (!needsAlt(err) || !isImageType(file.mime)) throw err;
            const alt = await new Promise<{ alt: string; decorative: boolean } | null>(done => setAsking({ file, done }));
            setAsking(null);
            if (alt === null) continue;
            linked.push(await linkMedia(api, siteId, { path: file.path, alt: alt.alt, ...(alt.decorative ? { decorative: true } : {}) }));
          }
        } catch (err) {
          notify(`${file.name}: ${errorText(err)}`, 'error');
        }
      }
      if (linked.length > 0) invalidateSiteData(siteId, 'media');
      return linked;
    },
    [api, siteId, notify, errorText],
  );
  return { link, dialog: asking ? <AltDialog file={asking.file} onDone={asking.done} /> : null };
}

/**
 * The kit's file picker over the site's files: it opens in the site's media folder (else the folder of the file already chosen, else of the
 * newest linked one, else the first root), uploads inside the picker go to the open folder; what is chosen is linked to the site.
 */
export function FilesPickDialog({ siteId, kind, current, multiple = false, title, onClose, onLinked }: {
  siteId: string;
  kind: PickerKind;
  /** The item already chosen: it starts selected. */
  current?: Media | null;
  multiple?: boolean;
  title: string;
  onClose: () => void;
  onLinked: (media: Media[]) => void;
}) {
  const api = useApi();
  const media = useSiteData('media', siteId);
  const site = useAsync(() => getSite(api, siteId), [api, siteId]);
  const { link, dialog } = useLinkFiles(siteId);
  const [picking, setPicking] = useState(true);
  const ready = !site.loading && !media.loading;
  const startPath = useMemo(() => {
    if (!ready) return undefined;
    const folder = site.data?.mediaFolder || undefined;
    if (current && current.status !== 'missing') return folderOf(current.path) ?? undefined;
    if (folder) return folder;
    const newest = [...(media.data ?? [])].filter(m => m.status !== 'missing').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return newest ? folderOf(newest.path) ?? undefined : undefined;
  }, [ready, site.data, media.data, current]);
  if (!ready) return null;
  return (
    <>
      <FilePicker
        open={picking}
        title={title}
        kind={kind}
        multiple={multiple}
        startPath={startPath}
        value={current && current.status !== 'missing' ? [current.path] : undefined}
        onClose={onClose}
        onPick={files => {
          setPicking(false);
          void link(files).then(linked => (linked.length > 0 ? onLinked(linked) : onClose()));
        }}
      />
      {dialog}
    </>
  );
}
