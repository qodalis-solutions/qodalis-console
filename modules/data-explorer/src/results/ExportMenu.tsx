import { useEffect, useRef, useState } from 'react';
import { DropdownMenu, Spinner, downloadBlob, useConsole } from '@qodalis/console-kit';
import { MAX_QUERY_LENGTH, cancelRequest, exportRows, type DataExplorerSource, type ExportFormat, type WireParameterType } from '../api';
import { capabilitiesOf, parameterStyleFor } from '../capabilities';
import { useI18n } from '../i18n';
import { toWireQuery } from '../parameters';
import { BUTTON } from '../ui';
import { stamp } from './files';

export interface ExportMenuProps {
  source: DataExplorerSource;
  /** What to export: the query that ran last (with its parameters), or an object as the object tab browses it. */
  query?: string;
  parameters?: Record<string, unknown>;
  parameterTypes?: Record<string, WireParameterType>;
  object?: string;
}

const FORMATS: { format: ExportFormat; label: string }[] = [
  { format: 'csv', label: 'CSV' },
  { format: 'json', label: 'JSON' },
  { format: 'ndjson', label: 'NDJSON' },
];

const newId = (): string => (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

/**
 * "Export" for a source that can (`capabilities.export`): the server streams the query or object as CSV, JSON or
 * NDJSON, saved as `<source>-<yyyyMMdd-HHmmss>.<ext>`. It shows "Exporting…" with a way to cancel while it runs; when the
 * records it got equal the server's row limit (`X-Qcli-Export-Max-Rows`) it says there may be more. Refusals and
 * failures are a toast with the server's message.
 */
export default function ExportMenu({ source, query, parameters, parameterTypes, object }: ExportMenuProps) {
  const { t } = useI18n();
  const { fetch, notify } = useConsole();
  const [busy, setBusy] = useState<{ controller: AbortController; requestId: string } | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const mounted = useRef(true);
  const live = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      live.current?.abort();
    };
  }, []);

  if (!capabilitiesOf(source).export) return null;

  const start = async (format: ExportFormat) => {
    if (live.current) return;
    if (object === undefined && (query?.length ?? 0) > MAX_QUERY_LENGTH) {
      notify(t('results.exportFailed', { message: t('editor.refused_query_too_long') }), 'error');
      return;
    }
    const controller = new AbortController();
    const requestId = newId();
    live.current = controller;
    setBusy({ controller, requestId });
    setLimit(null);
    const outcome = await exportRows(
      fetch,
      { source: source.name, ...(object !== undefined ? { object } : { query: parameters && query !== undefined ? toWireQuery(query, parameterStyleFor(source)) : query }), ...(parameters ? { parameters, ...(parameterTypes ? { parameterTypes } : {}) } : {}), format, requestId },
      controller.signal,
    );
    live.current = null;
    if (!mounted.current) return;
    setBusy(null);
    if (outcome.kind === 'cancelled') return;
    if (outcome.kind !== 'ok') {
      notify(t('results.exportFailed', { message: outcome.message }), 'error');
      return;
    }
    downloadBlob(outcome.data.blob, `${source.name}-${stamp()}.${format}`);
    const max = outcome.data.maxRows;
    if (max !== null && outcome.data.records === max) setLimit(max);
  };

  const cancel = () => {
    if (!busy) return;
    busy.controller.abort();
    void cancelRequest(fetch, busy.requestId);
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {busy ? (
        <>
          <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted"><Spinner size={12} />{t('results.exporting')}</span>
          <button type="button" onClick={cancel} className={BUTTON}>{t('results.exportCancel')}</button>
        </>
      ) : (
        <DropdownMenu
          buttonClassName={BUTTON}
          items={FORMATS.map(({ format, label }) => ({
            key: format,
            label,
            disabled: query === undefined && object === undefined,
            onSelect: () => void start(format),
          }))}
        >
          {t('results.export')}
        </DropdownMenu>
      )}
      {limit !== null && <span role="status" className="text-xs text-warning">{t('results.exportLimit', { count: limit })}</span>}
    </span>
  );
}
