import { useId, useState, type Ref } from 'react';
import type { PickerKind } from '@qodalis/console-kit';
import type { Media } from '../api';
import { useI18n } from '../i18n';
import { isImageType } from '../mediaView';
import { FileIcon } from '../mediaUpload';
import { FilesPickDialog } from '../mediaFiles';
import { BUTTON, INPUT } from '../ui';
import { Icon } from '../icons';
import { useSiteData } from './data';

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
  /** What the Files picker offers (others are dimmed): default `image`. */
  kind?: PickerKind;
  /** Kept for callers that say it with a flag: `false` is `kind="any"`. */
  imagesOnly?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  inputRef?: Ref<HTMLButtonElement>;
  /** A smaller button (32 px thumbnail), for a form that sits among text fields. */
  compact?: boolean;
  /** `image`: a 64 px preview (a neutral picture icon while empty) with the file name and the buttons Change and Remove (a logo, a favicon). */
  variant?: 'button' | 'image';
}

/** A thumbnail of a linked file (the file icon for anything but a picture, and for a file that is gone). */
export function MediaThumb({ media, className = 'h-12 w-12' }: { media: Media; className?: string }) {
  return isImageType(media.mime) && media.status !== 'missing'
    ? <img src={media.url} alt="" loading="lazy" className={`${className} shrink-0 rounded-lg object-cover bg-control`} />
    : <FileIcon className={className} />;
}

/**
 * A button that shows the chosen file (thumbnail, name, alt text) and opens the Files picker (kit) in the site's media folder: choosing a
 * file links it to the site (the same file again gives the same item) and stores the item's id; uploads happen inside the picker. A file
 * that is gone from Files shows as missing with "Choose another".
 */
export default function MediaPicker({ siteId, value, onChange, label, id, disabled = false, kind, imagesOnly = true, inputRef, compact = false, variant = 'button', ...aria }: MediaPickerProps) {
  const { t } = useI18n();
  const files = useSiteData('media', siteId);
  const [open, setOpen] = useState(false);
  const valueId = useId();
  const current = value ? files.data?.find(m => m.id === value) : undefined;
  const describedBy = [aria['aria-describedby'], value ? valueId : undefined].filter(Boolean).join(' ') || undefined;

  const gone = !!value && ((!current && !!files.data) || current?.status === 'missing');
  const summary = !value ? t('site.picker.media.none') : gone ? t('site.picker.media.missing') : current ? current.name : t('site.picker.media.loading');
  const action = gone ? t('site.picker.media.another') : value ? t('site.picker.media.change') : t('site.picker.media.choose');
  const dialog = open && (
    <FilesPickDialog
      siteId={siteId}
      kind={kind ?? (imagesOnly ? 'image' : 'any')}
      title={label}
      current={current}
      onClose={() => setOpen(false)}
      onLinked={([media]) => {
        onChange(media.id);
        setOpen(false);
      }}
    />
  );
  if (variant === 'image') {
    const missing = gone;
    return (
      <>
        <div className={`flex items-center gap-3 rounded-lg border bg-field p-2 ${aria['aria-invalid'] ? 'border-error' : 'border-field-border'}`}>
          <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-control text-subtle">
            {current && !gone && isImageType(current.mime) ? <img src={current.url} alt="" className="h-full w-full object-contain" /> : <Icon name="image" className="h-6 w-6" />}
          </span>
          <span className="min-w-0 flex-1">
            <span id={valueId} className={`block truncate text-sm ${missing ? 'text-error' : value ? 'text-heading' : 'text-subtle'}`}>{summary}</span>
            {current?.alt && <span className="block truncate text-xs text-muted">{current.alt}</span>}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            <button type="button" id={id} ref={inputRef} disabled={disabled} aria-label={label} aria-haspopup="dialog" aria-invalid={aria['aria-invalid']} aria-describedby={[aria['aria-describedby'], valueId].filter(Boolean).join(' ')} onClick={() => setOpen(true)} className={BUTTON}>
              {action}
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
          <span className={`block truncate ${gone ? 'text-error' : value ? 'text-heading' : 'text-subtle'}`}>{summary}</span>
          {current?.alt && <span className="block truncate text-xs text-muted">{current.alt}</span>}
        </span>
        <span aria-hidden className="text-xs text-muted shrink-0">{action}</span>
      </button>
      {value && <span id={valueId} className="sr-only">{current ? `${current.name}${current.alt ? `, ${current.alt}` : ''}` : summary}</span>}
      {dialog}
    </>
  );
}
