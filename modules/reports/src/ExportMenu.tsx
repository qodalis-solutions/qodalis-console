import { useState } from 'react';
import { DropdownMenu, errorText, useConsole } from '@qodalis/console-kit';
import { downloadExport, saveBlob, type ReportFormatInfo } from './api';
import { useI18n } from './i18n';
import { BUTTON } from './ui';

/**
 * The export menu: one item per format the server announces (`/capabilities` `reports.formats`). Choosing one fetches
 * `path(format)` with the Console's sign-in and saves the file under the name the server gives it.
 */
export default function ExportMenu({ formats, path, fallbackName, label, disabled = false }: {
  formats: ReportFormatInfo[];
  path: (format: string) => string;
  fallbackName: (format: string) => string;
  label?: string;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const { fetch, notify } = useConsole();
  const [busy, setBusy] = useState<string | null>(null);
  if (formats.length === 0) return null;

  const download = async (format: ReportFormatInfo) => {
    setBusy(format.format);
    try {
      const { blob, name } = await downloadExport(fetch, path(format.format), fallbackName(format.format));
      saveBlob(blob, name);
      notify(t('reports.export.done', { name }), 'success');
    } catch (err) {
      notify(t('reports.export.failed', { message: errorText(err) }), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <DropdownMenu
      label={label ?? t('reports.export.menu')}
      buttonClassName={`${BUTTON} ${disabled || busy ? 'opacity-60 pointer-events-none' : ''}`}
      items={formats.map(f => ({ key: f.format, label: f.title || f.format.toUpperCase(), disabled: disabled || busy !== null, onSelect: () => void download(f) }))}
    >
      {busy ? t('reports.export.running') : `${label ?? t('reports.export.menu')} ▾`}
    </DropdownMenu>
  );
}
