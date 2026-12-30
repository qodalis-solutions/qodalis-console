import { useRef, useState } from 'react';
import { BUTTON_CLASS } from '../form/styles';
import { formatBytes } from '../format';
import { useTranslations } from '../i18n/translations';
import { FileIcon } from './FileIcon';
import { FilePicker, type FilePickerProps } from './FilePicker';
import { Thumbnail } from './Thumbnail';
import { baseName } from './api';
import { kindOf, type PickerKind } from './kinds';
import messages from './messages';
import { useFsFetch } from './useFsFetch';
import type { FsFetch, PickedFile } from './types';

/** A chosen file as a field holds it: a path is enough (a schema stores only that), the rest is shown when known. */
export type FileValue = Partial<PickedFile> & { path: string };

export interface FileInputProps extends Pick<FilePickerProps, 'kind' | 'accept' | 'multiple' | 'startPath' | 'canWrite'> {
  value: readonly FileValue[];
  onChange: (files: PickedFile[]) => void;
  /** The server's `fetch`; inside a Console extension the Console's is used. */
  fetch?: FsFetch;
  id?: string;
  name?: string;
  /** The field's name: the choose button is announced as "<label>: <action>" ("Cover image: Choose a file…"). */
  label?: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  required?: boolean;
  onBlur?: () => void;
}

const toEntry = (file: FileValue) => ({
  name: file.name ?? baseName(file.path), path: file.path, type: 'file' as const, size: file.size ?? 0, modified: '', mime: file.mime, etag: file.etag,
});

/**
 * The control behind {@link FileField}: a button that opens the {@link FilePicker}, and the chosen files under it (a thumbnail for
 * pictures, the name, the size when known, a Remove button each). With `multiple` the picker adds to the list.
 */
export function FileInput({ value, onChange, fetch: override, id, name, label, disabled, invalid, describedBy, required, onBlur, kind = 'any', accept, multiple = false, startPath, canWrite }: FileInputProps) {
  const { t, formatNumber } = useTranslations(messages);
  const fetch = useFsFetch(override);
  const [open, setOpen] = useState(false);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const has = value.length > 0;
  const chooseLabel = has && !multiple ? t('files.fieldChange') : multiple ? (has ? t('files.fieldAdd') : t('files.fieldChooseMany')) : t('files.fieldChoose');

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          ref={chooseButton} type="button" id={id} name={name} disabled={disabled} aria-label={label ? `${label}: ${chooseLabel}` : undefined}
          aria-invalid={invalid || undefined} aria-describedby={describedBy} aria-required={required || undefined} aria-haspopup="dialog"
          className={BUTTON_CLASS} onClick={() => setOpen(true)}
        >{chooseLabel}</button>
        {!has && <span className="text-xs text-subtle">{t('files.fieldNone')}</span>}
      </div>
      {has && (
        <ul className="space-y-1.5">
          {value.map(file => {
            const entry = toEntry(file);
            return (
              <li key={file.path} className="flex items-center gap-2.5 rounded-lg border border-border bg-field px-2 py-1.5">
                {kindOf(entry) === 'image'
                  ? <Thumbnail entry={entry} fetch={fetch} className="w-10 h-10 rounded shrink-0" iconSize={18} />
                  : <span className="w-10 h-10 flex items-center justify-center rounded bg-control shrink-0"><FileIcon kind={kindOf(entry)} /></span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-text" title={file.path}>{entry.name}</span>
                  <span className="block truncate text-[11px] text-subtle">{file.size ? `${formatBytes(file.size, formatNumber)} · ` : ''}{file.path}</span>
                </span>
                {!disabled && (
                  <button
                    type="button" className={`${BUTTON_CLASS} !px-2`} aria-label={t('files.fieldRemove', { name: entry.name })} title={t('files.fieldRemove', { name: entry.name })}
                    onClick={() => {
                      onChange(value.filter(v => v.path !== file.path) as PickedFile[]);
                      onBlur?.();
                      // The removed row (and its button) is gone: focus goes to the field's choose button, not to the page
                      chooseButton.current?.focus();
                    }}
                  >✕</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <FilePicker
        open={open}
        onClose={() => { setOpen(false); onBlur?.(); }}
        fetch={override}
        kind={kind}
        accept={accept}
        multiple={multiple}
        startPath={startPath}
        canWrite={canWrite}
        value={value.map(v => v.path)}
        onPick={files => {
          setOpen(false);
          const merged = multiple ? [...value.filter(v => !files.some(f => f.path === v.path)), ...files] : files;
          onChange(merged as PickedFile[]);
          onBlur?.();
        }}
      />
    </div>
  );
}

export type { PickerKind };
