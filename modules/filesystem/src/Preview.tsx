import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  FS_API, FileEditor, FileIcon, Modal, Spinner, errorCode, fetchFileBlob, useFileUrl, formatBytes, isEditableKind, kindOf, parentOf, readText, useConfirm,
  useTranslations, writeText, type FileEditorAdapter, type FileEditorHandle, type FsEntry, type FsFetch,
} from '@qodalis/console-kit';
import { SaveAsDialog } from './Dialogs';
import { messages } from './messages';

/** Largest file loaded whole for a picture, a sound, a film or a PDF when the server has no download tickets (without one the browser cannot stream a request that needs the sign-in). */
export const MEDIA_LIMIT = 100 * 1024 * 1024;
const HEX_BYTES = 1024;

const isHttpUrl = (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value);

/** Links open in a new tab, pictures become links with their alt text (nothing is loaded from other hosts), tables scroll. */
const MARKDOWN: Components = {
  a: ({ href, title, children }) => (isHttpUrl(href) ? <a href={href} title={title} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline">{children}</a> : <span>{children}</span>),
  img: ({ src, alt }) => (isHttpUrl(src) ? <a href={src} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline">{alt || src}</a> : <span>{alt}</span>),
  table: ({ children }) => <div className="overflow-x-auto"><table className="text-sm border-collapse">{children}</table></div>,
};
const PROSE = [
  'text-sm text-text leading-relaxed break-words',
  '[&_h1]:text-xl [&_h1]:font-semibold [&_h1]:text-heading [&_h1]:mt-4 [&_h1]:mb-2',
  '[&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-heading [&_h2]:mt-4 [&_h2]:mb-2',
  '[&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-heading [&_h3]:mt-3 [&_h3]:mb-1',
  '[&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-2 [&_li]:my-0.5 [&_table]:my-3',
  '[&_code]:font-mono [&_code]:text-xs [&_code]:bg-control [&_code]:px-1 [&_code]:rounded',
  '[&_pre]:bg-control [&_pre]:p-3 [&_pre]:rounded-lg [&_pre]:overflow-x-auto [&_pre_code]:bg-transparent [&_pre_code]:p-0',
  '[&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted',
  '[&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1',
].join(' ');

/** The rendered Markdown of `text`. Raw HTML in it is dropped (`skipHtml`), never put into the page. */
export function MarkdownView({ text }: { text: string }) {
  return (
    <div className={PROSE} data-testid="markdown-view">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN} skipHtml>{text}</ReactMarkdown>
    </div>
  );
}

/** `00000000  48 65 6c 6c 6f …  |Hello|` for the first bytes of a file. */
export function hexDump(bytes: Uint8Array): string {
  const lines: string[] = [];
  for (let at = 0; at < bytes.length; at += 16) {
    const row = Array.from(bytes.slice(at, at + 16));
    const hex = row.map(b => b.toString(16).padStart(2, '0')).join(' ').padEnd(47, ' ');
    const text = row.map(b => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${at.toString(16).padStart(8, '0')}  ${hex}  |${text}|`);
  }
  return lines.join('\n');
}

type Loaded<T> = { key: string; value?: T; error?: unknown };

/** Loads `load()` again whenever `key` changes; the answer carries its key so a slower earlier one is never shown. */
function useLoaded<T>(key: string, load: (signal: AbortSignal) => Promise<T>): { value?: T; error?: unknown; loading: boolean } {
  const [answer, setAnswer] = useState<Loaded<T> | null>(null);
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; });
  useEffect(() => {
    const controller = new AbortController();
    loadRef.current(controller.signal).then(
      value => { if (!controller.signal.aborted) setAnswer({ key, value }); },
      error => { if (!controller.signal.aborted) setAnswer({ key, error }); },
    );
    return () => controller.abort();
  }, [key]);
  const current = answer?.key === key ? answer : null;
  return { value: current?.value, error: current?.error, loading: current === null };
}

function useObjectUrl(blob: Blob | undefined): string | undefined {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : undefined), [blob]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return url;
}

function Note({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 px-4 text-center text-sm text-muted">
      <p>{children}</p>
      {action}
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted" role="status"><Spinner />{label}</div>;
}

function MediaBody({ entry, fetch, fit, onDownload }: { entry: FsEntry; fetch: FsFetch; fit: boolean; onDownload: () => void }) {
  const { t } = useTranslations(messages);
  const kind = kindOf(entry);
  // A download ticket makes the file an element's `src`: the browser streams it (ranges) with no size limit. A server without
  // tickets gets the file through fetch into a Blob, up to MEDIA_LIMIT.
  const { url: ticketed, renew } = useFileUrl(fetch, entry.path);
  const blobMode = ticketed === null;
  const tooBig = blobMode && entry.size > MEDIA_LIMIT;
  const { value: blob, error, loading } = useLoaded(`${entry.path}|${entry.etag ?? entry.modified}|${blobMode}`, async signal => {
    if (!blobMode || tooBig) return undefined;
    const raw = await fetchFileBlob(fetch, entry.path, { inline: true, signal });
    // A picture is always shown as a picture, whatever the server called it: an SVG only ever runs as an <img>
    const type = entry.name.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : raw.type || entry.mime || '';
    return new Blob([raw], { type });
  });
  const objectUrl = useObjectUrl(blob);
  const url = typeof ticketed === 'string' ? ticketed : objectUrl;
  const element = useRef<HTMLMediaElement | null>(null);
  const resumeAt = useRef(0);
  const retries = useRef(0);
  // The ticket ran out while playing (or never worked): one fresh ticket, then the element carries on from where it was
  const onFailed = () => {
    if (typeof ticketed !== 'string' || retries.current >= 2) return;
    retries.current++;
    resumeAt.current = element.current?.currentTime ?? 0;
    void renew();
  };
  const onLoadedMetadata = () => {
    if (element.current && resumeAt.current > 0) {
      element.current.currentTime = resumeAt.current;
      void element.current.play().catch(() => undefined);
      resumeAt.current = 0;
    }
  };
  if (tooBig) return <Note action={<button type="button" onClick={onDownload} className="px-3 py-1.5 text-xs bg-primary/20 hover:bg-primary/30 text-accent rounded-lg">{t('filesystem.download')}</button>}>{t('filesystem.tooLargeToShow', { size: formatBytes(entry.size), limit: formatBytes(MEDIA_LIMIT) })}</Note>;
  if (ticketed === undefined || (blobMode && loading)) return <Loading label={t('filesystem.loadingFile')} />;
  if (error || !url) return <Note>{t('filesystem.previewFailed')}</Note>;
  if (kind === 'image') {
    return (
      <div className={`w-full flex ${fit ? 'justify-center' : 'overflow-auto max-h-[60vh]'}`}>
        <img src={url} alt={entry.name} onError={onFailed} className={fit ? 'max-w-full max-h-[60vh] object-contain' : 'max-w-none'} />
      </div>
    );
  }
  if (kind === 'video') return <video ref={element as React.RefObject<HTMLVideoElement>} src={url} controls preload="metadata" onError={onFailed} onLoadedMetadata={onLoadedMetadata} className="w-full max-h-[70vh] bg-black rounded-lg" aria-label={entry.name} />;
  if (kind === 'audio') return <audio ref={element as React.RefObject<HTMLAudioElement>} src={url} controls preload="metadata" onError={onFailed} onLoadedMetadata={onLoadedMetadata} className="w-full" aria-label={entry.name} />;
  return <Note>{t('filesystem.previewFailed')}</Note>;
}

/**
 * A PDF is not embedded: the Console's policy has no `object-src`, and the browser's PDF viewer refuses the sandboxed answer the
 * server gives a file that is shown inline. With download tickets it opens in a tab of its own (the ticket carries the sign-in); without
 * them only Download is left.
 */
function PdfBody({ entry, fetch, onDownload }: { entry: FsEntry; fetch: FsFetch; onDownload: () => void }) {
  const { t } = useTranslations(messages);
  const { url } = useFileUrl(fetch, entry.path);
  const small = 'px-3 py-1.5 text-xs rounded-lg';
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 px-4 text-center">
      <FileIcon kind="pdf" size={48} />
      <p className="text-sm text-heading break-all">{entry.name}</p>
      <p className="text-xs text-muted">{formatBytes(entry.size)} · {t('filesystem.pdfNote')}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {typeof url === 'string' && <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={`${small} bg-control hover:bg-control-hover text-text`}>{t('filesystem.openNewTab')}</a>}
        <button type="button" onClick={onDownload} className={`${small} bg-primary/20 hover:bg-primary/30 text-accent`}>{t('filesystem.download')}</button>
      </div>
    </div>
  );
}

/** The first KiB of a file as hex: asked as a range, so a big file is not downloaded to look at its start. */
function HexBody({ entry, fetch }: { entry: FsEntry; fetch: FsFetch }) {
  const { t, formatNumber } = useTranslations(messages);
  const { value, error, loading } = useLoaded(`${entry.path}|${entry.etag ?? entry.modified}`, async signal => {
    const res = await fetch(`${FS_API}/download?path=${encodeURIComponent(entry.path)}&inline=1`, { headers: { Range: `bytes=0-${HEX_BYTES - 1}` }, signal });
    if (!res.ok) throw new Error(String(res.status));
    const buffer = new Uint8Array(await res.arrayBuffer());
    return hexDump(buffer.slice(0, HEX_BYTES));
  });
  if (loading) return <Loading label={t('filesystem.loadingFile')} />;
  if (error || value === undefined) return <Note>{t('filesystem.previewFailed')}</Note>;
  return (
    <div>
      <p className="text-xs text-subtle mb-2">{t('filesystem.binaryNote', { shown: formatNumber(Math.min(HEX_BYTES, entry.size)), size: formatBytes(entry.size, formatNumber) })}</p>
      <pre className="text-xs font-mono text-text bg-control rounded-lg p-3 overflow-x-auto" tabIndex={0} aria-label={t('filesystem.hexLabel', { name: entry.name })}>{value}</pre>
    </div>
  );
}

function TextBody({ entry, fetch, canWrite, editing, onSaved, onDirty, editorRef }: {
  entry: FsEntry; fetch: FsFetch; canWrite: boolean; editing: boolean; onSaved: () => void; onDirty: (dirty: boolean) => void; editorRef: React.Ref<FileEditorHandle>;
}) {
  const adapter = useMemo<FileEditorAdapter>(() => ({
    load: () => readText(fetch, entry.path),
    save: async (content, etag) => {
      const result = await writeText(fetch, entry.path, content, etag ? { ifMatch: etag } : { ifNoneMatch: true });
      return { etag: result.etag };
    },
  }), [fetch, entry.path]);
  return (
    <div className="h-[60vh]">
      <FileEditor key={entry.path} adapter={adapter} name={entry.name} mime={entry.mime} readOnly={!(canWrite && editing)} fill onSaved={onSaved} onDirtyChange={onDirty} editorRef={editorRef} />
    </div>
  );
}

function MarkdownBody({ entry, fetch }: { entry: FsEntry; fetch: FsFetch }) {
  const { t } = useTranslations(messages);
  const { value, error, loading } = useLoaded(`${entry.path}|${entry.etag ?? entry.modified}`, signal => readText(fetch, entry.path, signal));
  if (loading) return <Loading label={t('filesystem.loadingFile')} />;
  if (error || !value) return <Note>{errorCode(error) === 'too_large' ? t('filesystem.tooLargeText') : t('filesystem.previewFailed')}</Note>;
  return <MarkdownView text={value.content} />;
}

export interface PreviewProps {
  entry: FsEntry;
  /** The files of the open folder that can be stepped through (previous and next). */
  siblings: readonly FsEntry[];
  fetch: FsFetch;
  canWrite: boolean;
  onClose: () => void;
  onSelect: (entry: FsEntry) => void;
  onDownload: (entry: FsEntry) => void;
  /** A file was saved: lists the folder again. */
  onChanged: () => void;
  /** Opens in the editor (a file just created). */
  startEditing?: boolean;
  /** The file is no longer there (renamed or deleted by someone else): with unsaved text the person chooses Save as… or Discard. */
  gone?: boolean;
  /** The editor's unsaved state, so the page can hold this preview open and ask when the URL or the page changes under it. */
  onDirtyChange?: (dirty: boolean) => void;
  /** The text was saved as another file (`Save as…`). */
  onSavedAs?: (path: string) => void;
}

/**
 * A file shown in a dialog by its kind: pictures (fit or 100%), PDF, audio, video, Markdown (rendered or as source), text and
 * code in the editor (read only until Edit), and the first KiB as hex for anything else. Arrows step through the pictures and files of the folder.
 */
export default function Preview({ entry, siblings, fetch, canWrite, onClose, onSelect, onDownload, onChanged, startEditing = false, gone = false, onDirtyChange, onSavedAs }: PreviewProps) {
  const { t, formatNumber } = useTranslations(messages);
  const { confirm, dialog } = useConfirm();
  const kind = kindOf(entry);
  const [editing, setEditing] = useState(startEditing);
  const [dirty, setDirty] = useState(false);
  const [source, setSource] = useState(startEditing);
  const [fit, setFit] = useState(true);
  const [savingAs, setSavingAs] = useState(false);
  const editor = useRef<FileEditorHandle>(null);
  const index = siblings.findIndex(s => s.path === entry.path);
  const previous = index > 0 ? siblings[index - 1] : undefined;
  const next = index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : undefined;
  const textual = kind === 'text' || (kind === 'markdown' && source) || (kind === 'markdown' && editing);

  async function leave(go: () => void) {
    if (dirty && !(await confirm({ title: t('filesystem.unsavedTitle'), message: t('filesystem.unsavedMessage', { name: entry.name }), confirmLabel: t('filesystem.discard'), tone: 'danger' }))) return;
    setDirty(false);
    onDirtyChange?.(false);
    setEditing(false);
    go();
  }

  const changeDirty = (value: boolean) => { setDirty(value); onDirtyChange?.(value); };
  // A clean file that is gone has nothing to keep: the preview closes. With unsaved text it stays, with a choice.
  useEffect(() => { if (gone && !dirty) onClose(); });

  // Left and right arrows step through the folder (not while typing in the editor)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || (e.target as HTMLElement).closest?.('input,textarea,.cm-editor,select')) return;
      if (e.key === 'ArrowLeft' && previous) { e.preventDefault(); void leave(() => onSelect(previous)); }
      if (e.key === 'ArrowRight' && next) { e.preventDefault(); void leave(() => onSelect(next)); }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const body = textual
    ? <TextBody entry={entry} fetch={fetch} canWrite={canWrite} editing={editing} onSaved={onChanged} onDirty={changeDirty} editorRef={editor} />
    : kind === 'markdown' ? <MarkdownBody entry={entry} fetch={fetch} />
    : kind === 'pdf' ? <PdfBody entry={entry} fetch={fetch} onDownload={() => onDownload(entry)} />
    : kind === 'image' || kind === 'video' || kind === 'audio' ? <MediaBody entry={entry} fetch={fetch} fit={fit} onDownload={() => onDownload(entry)} />
    : <HexBody entry={entry} fetch={fetch} />;

  const small = 'px-3 py-1.5 text-xs rounded-lg transition-colors';
  return (
    <>
      <Modal
        open
        onClose={() => void leave(onClose)}
        title={<span className="truncate" title={entry.path}>{entry.name}</span>}
        description={`${formatBytes(entry.size, formatNumber)}${entry.mime ? ` · ${entry.mime}` : ''}`}
        size="full"
        actions={
          <>
            {kind === 'image' && <button type="button" onClick={() => setFit(f => !f)} aria-pressed={!fit} className={`${small} bg-control hover:bg-control-hover text-text`}>{fit ? t('filesystem.actualSize') : t('filesystem.fitToWindow')}</button>}
            {(kind === 'markdown') && <button type="button" onClick={() => setSource(s => !s)} aria-pressed={source} className={`${small} bg-control hover:bg-control-hover text-text`}>{source ? t('filesystem.showRendered') : t('filesystem.showSource')}</button>}
            {canWrite && isEditableKind(kind) && !editing && <button type="button" onClick={() => { setEditing(true); setSource(true); }} className={`${small} bg-control hover:bg-control-hover text-text`}>{t('filesystem.edit')}</button>}
            {canWrite && editing && <button type="button" onClick={() => void leave(() => undefined)} className={`${small} bg-control hover:bg-control-hover text-text`}>{t('filesystem.stopEditing')}</button>}
            <button type="button" onClick={() => onDownload(entry)} className={`${small} bg-primary/20 hover:bg-primary/30 text-accent`}>{t('filesystem.download')}</button>
          </>
        }
      >
        <div className="flex items-center justify-between gap-2 mb-3 text-xs text-muted">
          <button type="button" disabled={!previous} onClick={() => previous && void leave(() => onSelect(previous))} className={`${small} bg-control hover:bg-control-hover text-text disabled:opacity-40 disabled:cursor-not-allowed`} aria-label={t('filesystem.previous')}>‹ {t('filesystem.previous')}</button>
          <span aria-live="polite">{index >= 0 ? t('filesystem.position', { index: formatNumber(index + 1), count: formatNumber(siblings.length) }) : ''}</span>
          <button type="button" disabled={!next} onClick={() => next && void leave(() => onSelect(next))} className={`${small} bg-control hover:bg-control-hover text-text disabled:opacity-40 disabled:cursor-not-allowed`} aria-label={t('filesystem.next')}>{t('filesystem.next')} ›</button>
        </div>
        {gone && dirty && (
          <div role="alert" className="mb-3 rounded-lg border border-warning/40 bg-warning/[0.06] p-3 text-sm flex flex-wrap items-center justify-between gap-2">
            <span>{t('filesystem.fileGone')}</span>
            <span className="flex gap-2">
              <button type="button" onClick={() => setSavingAs(true)} className={`${small} bg-primary/20 hover:bg-primary/30 text-accent`}>{t('filesystem.saveAs')}</button>
              <button type="button" onClick={() => { setDirty(false); onDirtyChange?.(false); onClose(); }} className={`${small} bg-control hover:bg-control-hover text-text`}>{t('filesystem.discard')}</button>
            </span>
          </div>
        )}
        {body}
      </Modal>
      {savingAs && (
        <SaveAsDialog
          name={entry.name}
          onClose={() => setSavingAs(false)}
          onSave={async name => {
            const path = `${parentOf(entry.path).replace(/\/$/, '')}/${name}`;
            await writeText(fetch, path, editor.current?.getText() ?? '', { ifNoneMatch: true });
            setSavingAs(false);
            setDirty(false);
            onDirtyChange?.(false);
            onChanged();
            onSavedAs?.(path);
          }}
        />
      )}
      {dialog}
    </>
  );
}
