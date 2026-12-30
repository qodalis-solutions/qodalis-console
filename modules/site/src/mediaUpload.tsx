import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FormDialog, custom, formatBytes, useConsole, useForm } from '@qodalis/console-kit';
import { uploadMedia, type Media, type SiteInfo } from './api';
import { useI18n } from './i18n';
import { useErrorText } from './errors';
import { MAX_ALT, altProblem, isImageType, readDataUrl, readImageSize, refusalOf, typeNames, uploadFailure, type Refusal } from './mediaView';
import { INPUT } from './ui';

type Status = { kind: 'idle' } | { kind: 'busy' } | { kind: 'done' } | { kind: 'failed'; message: string };

interface Row {
  file: File;
  refusal: Refusal | null;
}

/** The largest image previewed as a thumbnail: bigger ones show the file icon (the preview is read into memory). */
const THUMB_LIMIT = 4 * 1024 * 1024;

/**
 * A thumbnail of an image file: the file itself through an object URL (revoked when the thumbnail goes away, the dialog closes or the
 * file changes), and if the browser refuses to show it (a policy without `blob:` images) or has no object URLs, a data URL read
 * from the file. A file icon for anything else, a big file or without browser support.
 */
export function FileThumb({ file, className = 'h-14 w-14' }: { file: File; className?: string }) {
  const previewable = isImageType(file.type) && file.size <= THUMB_LIMIT;
  // The object URL lives as long as the thumbnail shows this file; it is revoked when the file changes or the dialog closes
  const objectUrl = useMemo(() => (previewable && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null), [file, previewable]);
  useEffect(() => () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }, [objectUrl]);
  // The data URL read from the file, for a browser without object URLs or one that refuses to show them (kept with the file it was read for)
  const [read, setRead] = useState<{ file: File; url: string | null } | null>(null);
  const [refused, setRefused] = useState<File | null>(null);
  const needsData = previewable && (objectUrl === null || refused === file);
  useEffect(() => {
    if (!needsData) return;
    let live = true;
    void readDataUrl(file).then(url => {
      if (live) setRead({ file, url });
    });
    return () => {
      live = false;
    };
  }, [needsData, file]);
  const url = !previewable ? null : needsData ? (read?.file === file ? read.url : null) : objectUrl;
  return url ? (
    <img src={url} alt="" onError={() => (needsData ? setRead({ file, url: null }) : setRefused(file))} className={`${className} shrink-0 rounded-lg object-cover bg-control`} />
  ) : <FileIcon className={className} />;
}

export function FileIcon({ className = 'h-14 w-14' }: { className?: string }) {
  return (
    <span aria-hidden className={`${className} shrink-0 rounded-lg bg-control text-muted inline-flex items-center justify-center`}>
      <svg width="40%" height="40%" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5" />
      </svg>
    </span>
  );
}

/**
 * The upload of the chosen files: every image asks for its alt text first (Save stays disabled until each has one), files the
 * server would refuse (SVG, an unknown type, too large) are listed with the reason and left out, then one request per file in turn,
 * with the state of each. The dialog closes when every file is in; a failed file stays listed and Save sends it again.
 */
export default function UploadDialog({ siteId, info, files, onClose, onUploaded }: {
  siteId: string;
  info: Pick<SiteInfo, 'maxUploadBytes' | 'mediaTypes'>;
  files: File[];
  onClose: () => void;
  onUploaded: (media: Media) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const { fetch } = useConsole();
  const rows = useMemo<Row[]>(() => files.map(file => ({ file, refusal: refusalOf(file, info) })), [files, info]);
  const [status, setStatus] = useState<Status[]>(() => rows.map(() => ({ kind: 'idle' })));
  const statusRef = useRef(status);
  const form = useForm<{ alts: string[]; decorative: boolean[] }>({
    initial: { alts: rows.map(() => ''), decorative: rows.map(() => false) },
    rules: { alts: custom<string[], { alts: string[]; decorative: boolean[] }>((alts, values) => (rows.some((row, i) => !row.refusal && altProblem(alts[i] ?? '', row.file.type, values.decorative[i]) !== null) ? t('site.media.upload.altMissing') : null)) },
  });
  const uploadable = rows.filter(row => !row.refusal).length;

  const set = (index: number, next: Status) => {
    statusRef.current = statusRef.current.map((s, i) => (i === index ? next : s));
    setStatus(statusRef.current);
  };

  const refusalText = (refusal: Refusal) =>
    refusal.code === 'svg'
      ? t('site.media.refuse.svg')
      : refusal.code === 'type'
        ? t('site.media.refuse.type', { type: refusal.type, types: typeNames(info.mediaTypes) })
        : t('site.media.refuse.size', { size: formatBytes(refusal.size), max: formatBytes(refusal.max) });

  const save = async (values: { alts: string[]; decorative: boolean[] }) => {
    let failed = 0;
    for (let i = 0; i < rows.length; i++) {
      const { file, refusal } = rows[i];
      if (refusal || statusRef.current[i].kind === 'done') continue;
      set(i, { kind: 'busy' });
      try {
        const size = await readImageSize(file);
        onUploaded(await uploadMedia(fetch, siteId, file, values.decorative[i] ? '' : values.alts[i].trim(), size, values.decorative[i]));
        set(i, { kind: 'done' });
      } catch (err) {
        failed++;
        const why = uploadFailure(err);
        set(i, { kind: 'failed', message: why === 'size' ? t('site.media.refuse.serverSize') : why === 'type' ? t('site.media.refuse.serverType', { types: typeNames(info.mediaTypes) }) : errorText(err) });
      }
    }
    if (failed === 0) onClose();
  };

  const setAlt = (index: number, value: string) => form.setValue('alts', form.values.alts.map((a, i) => (i === index ? value : a)));
  const setDecorative = (index: number, on: boolean) => form.setValues({ alts: on ? form.values.alts.map((a, i) => (i === index ? '' : a)) : form.values.alts, decorative: form.values.decorative.map((d, i) => (i === index ? on : d)) });
  const busy = status.some(s => s.kind === 'busy');

  return (
    <FormDialog
      size="lg"
      title={t('site.media.upload.title', { count: files.length })}
      form={form}
      onSubmit={save}
      onClose={busy ? () => undefined : onClose}
      labels={{ alts: t('site.media.alt') }}
      submitLabel={t('site.media.upload.submit', { count: uploadable })}
      submitDisabled={uploadable === 0 || status.every((s, i) => rows[i].refusal !== null || s.kind === 'done')}
    >
      <p className="text-xs text-muted">{t('site.media.upload.hint')}</p>
      <ul className="space-y-3" aria-label={t('site.media.upload.files')}>
        {rows.map(({ file, refusal }, i) => {
          const image = isImageType(file.type);
          const decorative = form.values.decorative[i] === true;
          const problem = !refusal && image ? altProblem(form.values.alts[i] ?? '', file.type, decorative) : null;
          const st = status[i];
          let body: ReactNode;
          if (refusal) body = <p role="alert" className="text-xs text-error break-words">{refusalText(refusal)}</p>;
          else if (!image) body = <p className="text-xs text-muted">{t('site.media.upload.noAlt')}</p>;
          else {
            const showError = problem !== null && (form.submitted || (form.values.alts[i] ?? '') !== '' || form.touched.has('alts'));
            body = (
              <>
                <input
                  aria-label={t('site.media.upload.altFor', { name: file.name })}
                  placeholder={t('site.media.upload.altPlaceholder')}
                  value={form.values.alts[i] ?? ''}
                  disabled={form.saving || st.kind === 'done' || decorative}
                  onChange={e => setAlt(i, e.target.value)}
                  onBlur={() => form.touch('alts')}
                  aria-invalid={showError}
                  className={INPUT}
                  autoComplete="off"
                />
                <label className="flex items-center gap-2 text-xs text-muted">
                  <input type="checkbox" checked={decorative} disabled={form.saving || st.kind === 'done'} onChange={e => setDecorative(i, e.target.checked)} aria-label={t('site.media.upload.decorativeFor', { name: file.name })} />
                  {t('site.media.decorative')}
                </label>
                {showError && <p role="alert" className="text-xs text-error">{problem === 'long' ? t('site.media.upload.altLong', { max: MAX_ALT }) : t('site.media.upload.altRequired')}</p>}
              </>
            );
          }
          return (
            <li key={`${file.name}-${i}`} className="flex gap-3">
              <FileThumb file={file} />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-sm text-heading truncate" title={file.name}>
                  {file.name} <span className="text-xs text-muted">{formatBytes(file.size)}</span>
                </div>
                {body}
                {st.kind === 'busy' && <p className="text-xs text-muted" role="status">{t('site.media.upload.sending')}</p>}
                {st.kind === 'done' && <p className="text-xs text-success" role="status">{t('site.media.upload.done')}</p>}
                {st.kind === 'failed' && <p className="text-xs text-error break-words" role="alert">{st.message}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </FormDialog>
  );
}
