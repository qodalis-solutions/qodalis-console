import { useId, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { EmptyState, ErrorState, Modal, SkeletonText, useConsole } from '@qodalis/console-kit';
import type { Media } from '../api';
import { useSiteInfo } from '../hooks';
import { useI18n } from '../i18n';
import { isImageType, newestFirst, searchMedia } from '../mediaView';
import UploadDialog, { FileIcon } from '../mediaUpload';
import { BUTTON, INPUT } from '../ui';
import { Icon } from '../icons';
import { invalidateSiteData, useSiteData } from './data';

/** Picks one uploaded file of the site. */
export interface MediaPickerProps {
  siteId: string;
  /** A media id, or null. */
  value: string | null;
  onChange: (id: string | null) => void;
  /** The visible label (also the accessible name of the button that opens the picker). */
  label: string;
  /** DOM id of the control (FormField's `htmlFor`). */
  id?: string;
  disabled?: boolean;
  /** Only image types are offered (the default is true; false also offers PDFs). */
  imagesOnly?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  inputRef?: Ref<HTMLButtonElement>;
  /** A smaller button (32 px thumbnail), for a form that sits among text fields. */
  compact?: boolean;
  /** `image`: a 64 px preview (a neutral picture icon while empty) with the file name and the buttons Change and Remove (a logo, a favicon). */
  variant?: 'button' | 'image';
}

const PAGE = 48;

/** A thumbnail of an uploaded file (the file icon for a PDF). */
export function MediaThumb({ media, className = 'h-12 w-12' }: { media: Media; className?: string }) {
  return isImageType(media.contentType)
    ? <img src={media.url} alt="" loading="lazy" className={`${className} shrink-0 rounded-lg object-cover bg-control`} />
    : <FileIcon className={className} />;
}

/**
 * A button that shows the chosen file (thumbnail, name, alt text) and opens a dialog with the site's files: search, a grid of
 * buttons (one click chooses), Remove, and Upload new (for holders of `site:edit`).
 */
export default function MediaPicker({ siteId, value, onChange, label, id, disabled = false, imagesOnly = true, inputRef, compact = false, variant = 'button', ...aria }: MediaPickerProps) {
  const { t } = useI18n();
  const files = useSiteData('media', siteId);
  const [open, setOpen] = useState(false);
  const valueId = useId();
  const current = value ? files.data?.find(m => m.id === value) : undefined;
  const describedBy = [aria['aria-describedby'], value ? valueId : undefined].filter(Boolean).join(' ') || undefined;

  const summary = !value ? t('site.picker.media.none') : current ? current.fileName : files.data ? t('site.picker.media.missing') : t('site.picker.media.loading');
  const dialog = open && (
    <PickerDialog
      siteId={siteId}
      label={label}
      value={value}
      imagesOnly={imagesOnly}
      list={files}
      onClose={() => setOpen(false)}
      onPick={media => {
        onChange(media);
        setOpen(false);
      }}
    />
  );
  if (variant === 'image') {
    const missing = !!value && !current && !!files.data;
    return (
      <>
        <div className={`flex items-center gap-3 rounded-lg border bg-field p-2 ${aria['aria-invalid'] ? 'border-error' : 'border-field-border'}`}>
          <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-control text-subtle">
            {current && isImageType(current.contentType) ? <img src={current.url} alt="" className="h-full w-full object-contain" /> : <Icon name="image" className="h-6 w-6" />}
          </span>
          <span className="min-w-0 flex-1">
            <span id={valueId} className={`block truncate text-sm ${missing ? 'text-error' : value ? 'text-heading' : 'text-subtle'}`}>{summary}</span>
            {current?.alt && <span className="block truncate text-xs text-muted">{current.alt}</span>}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            <button type="button" id={id} ref={inputRef} disabled={disabled} aria-label={label} aria-haspopup="dialog" aria-invalid={aria['aria-invalid']} aria-describedby={[aria['aria-describedby'], valueId].filter(Boolean).join(' ')} onClick={() => setOpen(true)} className={BUTTON}>
              {value ? t('site.picker.media.change') : t('site.picker.media.choose')}
            </button>
            {value && <button type="button" disabled={disabled} aria-label={`${t('site.picker.media.remove')} ${label}`} onClick={() => onChange(null)} className={BUTTON}>{t('site.picker.media.remove')}</button>}
          </span>
        </div>
        {dialog}
      </>
    );
  }
  return (
    <>
      <button
        type="button"
        id={id}
        ref={inputRef}
        disabled={disabled}
        aria-label={label}
        aria-haspopup="dialog"
        aria-invalid={aria['aria-invalid']}
        aria-describedby={describedBy}
        onClick={() => setOpen(true)}
        className={`${INPUT} flex items-center gap-3 text-left ${compact ? 'min-h-10 py-1' : 'min-h-14'} disabled:opacity-60 disabled:cursor-not-allowed`}
      >
        {current ? <MediaThumb media={current} className={compact ? 'h-8 w-8' : undefined} /> : <FileIcon className={compact ? 'h-8 w-8' : 'h-12 w-12'} />}
        <span className="min-w-0 flex-1">
          <span className={`block truncate ${value && !current && files.data ? 'text-error' : value ? 'text-heading' : 'text-subtle'}`}>{summary}</span>
          {current?.alt && <span className="block truncate text-xs text-muted">{current.alt}</span>}
        </span>
        <span aria-hidden className="text-xs text-muted shrink-0">{value ? t('site.picker.media.change') : t('site.picker.media.choose')}</span>
      </button>
      {value && <span id={valueId} className="sr-only">{current ? `${current.fileName}${current.alt ? `, ${current.alt}` : ''}` : summary}</span>}
      {dialog}
    </>
  );
}

export function PickerDialog({ siteId, label, value, imagesOnly, list, onClose, onPick }: {
  siteId: string;
  label: string;
  value: string | null;
  imagesOnly: boolean;
  list: ReturnType<typeof useSiteData<'media'>>;
  onClose: () => void;
  onPick: (id: string | null) => void;
}) {
  const { t } = useI18n();
  const { hasPermission } = useConsole();
  const canUpload = hasPermission('site:edit');
  const info = useSiteInfo();
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [pending, setPending] = useState<File[] | null>(null);
  const chooser = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLUListElement>(null);
  const uploaded = useRef<string | null>(null);

  const candidates = useMemo(() => newestFirst((list.data ?? []).filter(m => !imagesOnly || isImageType(m.contentType))), [list.data, imagesOnly]);
  const matches = useMemo(() => searchMedia(candidates, query), [candidates, query]);
  const mediaTypes = (info.data?.mediaTypes ?? []).filter(type => !imagesOnly || type.startsWith('image/'));

  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const buttons = Array.from(grid.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    buttons[Math.max(0, Math.min(buttons.length - 1, next))]?.focus();
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="lg"
        title={label}
        actions={
          <>
            {value && <button type="button" className={BUTTON} onClick={() => onPick(null)}>{t('site.picker.media.remove')}</button>}
            <button type="button" className={BUTTON} onClick={onClose}>{t('site.picker.close')}</button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input type="search" aria-label={t('site.picker.media.search')} placeholder={t('site.picker.media.search')} value={query} onChange={e => { setQuery(e.target.value); setShown(PAGE); }} className={`${INPUT} sm:w-64`} autoComplete="off" />
            {canUpload && info.data && (
              <>
                <button type="button" className={BUTTON} onClick={() => chooser.current?.click()}>{t('site.picker.media.upload')}</button>
                <input
                  ref={chooser}
                  type="file"
                  hidden
                  tabIndex={-1}
                  aria-label={t('site.picker.media.uploadInput')}
                  accept={mediaTypes.join(',')}
                  onChange={e => {
                    const chosen = Array.from(e.target.files ?? []).slice(0, 1);
                    e.target.value = '';
                    if (chosen.length > 0) setPending(chosen);
                  }}
                />
              </>
            )}
          </div>
          {list.error != null && !list.data ? (
            <ErrorState title={t('site.picker.media.loadFailed')} error={list.error instanceof Error ? list.error.message : String(list.error)} onRetry={list.refresh} compact />
          ) : !list.data ? (
            <SkeletonText lines={3} label={t('site.picker.media.loading')} />
          ) : matches.length === 0 ? (
            <EmptyState message={candidates.length === 0 ? t('site.picker.media.empty') : t('site.picker.media.noMatch')} detail={candidates.length === 0 && canUpload ? t('site.picker.media.emptyHint') : undefined} />
          ) : (
            <>
              <ul ref={grid} onKeyDown={onKeyDown} aria-label={t('site.picker.media.files')} className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {matches.slice(0, shown).map(m => {
                  const selected = m.id === value;
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        aria-pressed={selected}
                        aria-label={m.alt ? `${m.fileName}, ${m.alt}` : m.fileName}
                        onClick={() => onPick(m.id)}
                        className={`w-full rounded-lg border p-1.5 text-left transition-colors hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected ? 'border-primary bg-primary/10' : 'border-border'}`}
                      >
                        <MediaThumb media={m} className="h-24 w-full" />
                        <span className="mt-1 block truncate text-xs text-heading">{m.fileName}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {matches.length > shown && (
                <button type="button" className={BUTTON} onClick={() => setShown(n => n + PAGE)}>{t('site.picker.media.more', { count: matches.length - shown })}</button>
              )}
            </>
          )}
        </div>
      </Modal>
      {pending && info.data && (
        <UploadDialog
          siteId={siteId}
          info={{ maxUploadBytes: info.data.maxUploadBytes, mediaTypes }}
          files={pending}
          onClose={() => {
            setPending(null);
            // The new file is chosen once the upload dialog is done
            if (uploaded.current) onPick(uploaded.current);
          }}
          onUploaded={media => {
            invalidateSiteData(siteId, 'media');
            uploaded.current = media.id;
          }}
        />
      )}
    </>
  );
}
