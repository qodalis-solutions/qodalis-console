import { useEffect, type ReactNode } from 'react';
import type { PickedFile } from '@qodalis/console-kit';

/** The files the fake picker offers (set before opening it). */
export const fakeFiles: { current: PickedFile[] } = { current: [] };
/** What the fake picker was last opened with. */
export const lastPicker: { current: { kind?: string; startPath?: string; multiple?: boolean; value?: readonly string[]; title?: string; notice?: ReactNode } | null } = { current: null };

export const pickedFile = (path: string, extra: Partial<PickedFile> = {}): PickedFile => {
  const name = path.split('/').pop() ?? path;
  return { path, name, size: 100, mime: /\.pdf$/i.test(name) ? 'application/pdf' : /\.woff2$/i.test(name) ? 'font/woff2' : 'image/png', etag: `etag-${name}`, ...extra };
};

/** Stands in for the kit's `FilePicker` (which talks to the filesystem API): one button per offered file, and "Pick all". */
export function FakeFilePicker(props: { open: boolean; onClose: () => void; onPick: (files: PickedFile[]) => void; kind?: string; startPath?: string; multiple?: boolean; value?: readonly string[]; title?: string; notice?: ReactNode }) {
  const { open, kind, startPath, multiple, value, title, notice } = props;
  useEffect(() => {
    if (open) lastPicker.current = { kind, startPath, multiple, value, title, notice };
  }, [open, kind, startPath, multiple, value, title, notice]);
  if (!open) return null;
  return (
    <div role="dialog" aria-label={props.title ?? 'Choose a file'} data-kind={props.kind} data-start={props.startPath ?? ''}>
      {notice && <p role="note" data-testid="file-picker-notice">{notice}</p>}
      {fakeFiles.current.map(f => <button key={f.path} type="button" onClick={() => props.onPick([f])}>{`Pick ${f.name}`}</button>)}
      {props.multiple && <button type="button" onClick={() => props.onPick(fakeFiles.current)}>Pick all</button>}
      <button type="button" onClick={props.onClose}>Close picker</button>
    </div>
  );
}
