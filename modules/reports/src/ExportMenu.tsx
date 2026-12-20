import { useState } from 'react';
import { DropdownMenu, Spinner, errorText, useConsole } from '@qodalis/console-kit';
import { requestExport, saveBlob, downloadExport, type ReportFormatInfo } from './api';
import { useI18n } from './i18n';
import { useRunWatcher, waitLimitMs } from './runWatch';
import { BUTTON } from './ui';

interface Pending {
  runId: string;
  format: string;
}

/**
 * The export menu: one item per format the server offers (`/capabilities` `reports.formats` and `reports.queuedFormats`; a
 * worker-only format says so). Choosing one fetches `path(format)` with the Console's sign-in and saves the file under the name
 * the server gives it. A server that hands the work to a worker answers 202 `{ runId }`: the run is polled (several can be
 * in flight) and the file is downloaded from its link when it is ready.
 */
export default function ExportMenu({ formats, path, fallbackName, label, disabled = false, timeoutSeconds = 60 }: {
  formats: ReportFormatInfo[];
  path: (format: string) => string;
  fallbackName: (format: string) => string;
  label?: string;
  disabled?: boolean;
  timeoutSeconds?: number;
}) {
  const { t } = useI18n();
  const { fetch, notify } = useConsole();
  const watch = useRunWatcher();
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  if (formats.length === 0 && pending.length === 0) return null;

  const save = async (url: string, fallback: string) => {
    const { blob, name } = await downloadExport(fetch, url, fallback);
    saveBlob(blob, name);
    notify(t('reports.export.done', { name }), 'success');
  };

  const follow = async (queued: Pending, fallback: string) => {
    const item = (list: Pending[]) => list.filter(p => p.runId !== queued.runId);
    setPending(list => [...list, queued]);
    try {
      const r = await watch(queued.runId, waitLimitMs(timeoutSeconds));
      if (r.outcome === 'cancelled') return;
      if (r.outcome === 'timeout') notify(t('reports.export.timeout', { format: queued.format.toUpperCase(), runId: queued.runId }), 'error');
      else if (r.outcome === 'error') notify(t('reports.export.failed', { message: errorText(r.error) }), 'error');
      else if (r.outcome === 'failed' || !r.status.file) notify(t('reports.export.failed', { message: r.status.error?.message ?? r.outcome }), 'error');
      else await save(r.status.file.url, r.status.file.name || fallback);
    } catch (err) {
      notify(t('reports.export.failed', { message: errorText(err) }), 'error');
    } finally {
      setPending(item);
    }
  };

  const download = async (format: ReportFormatInfo) => {
    setBusy(format.format);
    try {
      const fallback = fallbackName(format.format);
      const result = await requestExport(fetch, path(format.format), fallback);
      if ('queued' in result) {
        notify(t('reports.export.queued', { format: format.format.toUpperCase() }), 'info');
        void follow({ runId: result.queued.runId, format: format.format }, fallback);
      } else {
        saveBlob(result.blob, result.name);
        notify(t('reports.export.done', { name: result.name }), 'success');
      }
    } catch (err) {
      notify(t('reports.export.failed', { message: errorText(err) }), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {formats.length > 0 && (
        <DropdownMenu
          label={label ?? t('reports.export.menu')}
          buttonClassName={`${BUTTON} ${disabled || busy ? 'opacity-60 pointer-events-none' : ''}`}
          items={formats.map(f => ({
            key: f.format,
            label: `${f.title || f.format.toUpperCase()}${f.worker ? ` · ${t('reports.export.worker')}` : ''}`,
            title: f.worker ? t('reports.export.workerHint') : undefined,
            disabled: disabled || busy !== null,
            onSelect: () => void download(f),
          }))}
        >
          {busy ? t('reports.export.running') : `${label ?? t('reports.export.menu')} ▾`}
        </DropdownMenu>
      )}
      {pending.map(p => (
        <span key={p.runId} role="status" className="text-xs text-subtle inline-flex items-center gap-1.5">
          <Spinner size={12} />
          {t('reports.export.queued', { format: p.format.toUpperCase() })}
        </span>
      ))}
    </span>
  );
}
