import { useState } from 'react';
import { Checkbox, Modal, formatBytes, useTranslations } from '@qodalis/console-kit';
import { messages } from './messages';
import type { ConflictChoice, ConflictPrompt, UploadJob } from './uploads';

const STATUS_KEY = {
  waiting: 'filesystem.upWaiting', active: 'filesystem.upActive', done: 'filesystem.upDone', failed: 'filesystem.upFailed',
  skipped: 'filesystem.upSkipped', cancelled: 'filesystem.upCancelled',
} as const;

/** A name that is taken: replace it, keep both (the new one is renamed) or skip it; "for all" answers the rest of the batch. */
export function ConflictDialog({ prompt }: { prompt: ConflictPrompt }) {
  const { t } = useTranslations(messages);
  const [all, setAll] = useState(false);
  const answer = (choice: ConflictChoice) => prompt.resolve({ choice, all });
  const btn = 'px-3 py-1.5 text-xs rounded-lg transition-colors';
  return (
    <Modal
      open
      size="sm"
      closeOnBackdrop={false}
      onClose={() => answer('skip')}
      title={t('filesystem.conflictTitle')}
      actions={(
        <>
          <button type="button" onClick={() => answer('skip')} className={`${btn} bg-control hover:bg-control-hover text-text`}>{t('filesystem.skip')}</button>
          <button type="button" onClick={() => answer('rename')} className={`${btn} bg-control hover:bg-control-hover text-text`}>{t('filesystem.keepBoth')}</button>
          <button type="button" onClick={() => answer('replace')} className={`${btn} bg-error/20 hover:bg-error/30 text-error`}>{t('filesystem.replace')}</button>
        </>
      )}
    >
      <div className="space-y-3 text-sm text-text">
        <p>{t('filesystem.conflictMessage', { name: prompt.name })}</p>
        <Checkbox checked={all} onChange={setAll} label={t('filesystem.conflictAll')} />
      </div>
    </Modal>
  );
}

/**
 * The uploads of this visit: one row per file with its state (waiting, uploading, done, failed with the reason) and a cancel for
 * the ones not finished; the line above counts them. Fixed to the bottom corner so it never moves the list.
 */
export default function UploadPanel({ jobs, onCancel, onCancelAll, onClear }: { jobs: readonly UploadJob[]; onCancel: (id: number) => void; onCancelAll: () => void; onClear: () => void }) {
  const { t, formatNumber } = useTranslations(messages);
  const [open, setOpen] = useState(true);
  if (jobs.length === 0) return null;
  const finished = jobs.filter(j => j.status !== 'waiting' && j.status !== 'active');
  const running = jobs.length - finished.length;
  const failed = jobs.filter(j => j.status === 'failed').length;
  return (
    <section aria-label={t('filesystem.uploads')} className="fixed z-30 bottom-3 right-3 left-3 sm:left-auto sm:w-96 bg-popover border border-border rounded-xl shadow-2xl overflow-hidden">
      <header className="flex items-center gap-2 px-3 py-2 border-b border-border">
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex-1 min-w-0 text-left text-sm text-heading font-medium truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded">
          <span role="status" aria-live="polite">
            {running > 0 ? t('filesystem.uploadProgress', { done: formatNumber(finished.length), total: formatNumber(jobs.length) }) : failed > 0 ? t('filesystem.uploadFinishedFailed', { count: formatNumber(failed) }) : t('filesystem.uploadFinished', { count: formatNumber(jobs.length) })}
          </span>
        </button>
        {running > 0
          ? <button type="button" onClick={onCancelAll} className="text-xs text-muted hover:text-text px-1.5">{t('filesystem.cancelAll')}</button>
          : <button type="button" onClick={onClear} className="text-xs text-muted hover:text-text px-1.5">{t('filesystem.clear')}</button>}
      </header>
      {open && (
        <ul className="max-h-60 overflow-y-auto divide-y divide-border">
          {jobs.map(job => (
            <li key={job.id} className="flex items-center gap-2 px-3 py-1.5 text-xs">
              <div className="min-w-0 flex-1">
                <div className="truncate text-text" title={job.relativePath || job.name}>{job.relativePath || job.name}</div>
                <div className={`truncate ${job.status === 'failed' ? 'text-error' : job.status === 'done' ? 'text-success' : 'text-subtle'}`}>
                  {t(STATUS_KEY[job.status])}{job.status === 'failed' && job.message ? `: ${job.message}` : ''} · {job.status === 'active' && job.loaded !== undefined ? `${formatBytes(job.loaded, formatNumber)} / ` : ''}{formatBytes(job.size, formatNumber)}
                </div>
                {job.status === 'active' && (
                  <div className="h-1 mt-1 rounded bg-control overflow-hidden" role="progressbar" aria-label={job.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.loaded !== undefined && job.size ? Math.round((job.loaded / job.size) * 100) : undefined}>
                    {job.loaded !== undefined && job.size
                      ? <div className="h-full bg-primary rounded transition-[width]" style={{ width: `${Math.min(100, (job.loaded / job.size) * 100)}%` }} />
                      : <div className="h-full w-1/3 bg-primary rounded motion-safe:animate-pulse" />}
                  </div>
                )}
              </div>
              {(job.status === 'waiting' || job.status === 'active') && <button type="button" onClick={() => onCancel(job.id)} aria-label={t('filesystem.cancelUpload', { name: job.name })} className="text-muted hover:text-text px-1">✕</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
