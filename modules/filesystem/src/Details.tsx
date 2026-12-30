import { useEffect, useState } from 'react';
import { SidePanel, Spinner, baseName, fileUsage, formatBytes, kindOf, parentOf, useTranslations, type FsEntry, type FsFetch, type FsUsage } from '@qodalis/console-kit';
import { UsageList } from './Dialogs';
import { messages } from './messages';

type Usage = { path: string; items?: FsUsage[]; failed?: boolean };

/** One entry's details beside the page: where it is, its size, type and dates, and (for a file) which plugins use it. */
export default function Details({ entry, fetch, onClose }: { entry: FsEntry; fetch: FsFetch; onClose: () => void }) {
  const { t, formatNumber, formatDate } = useTranslations(messages);
  const [usage, setUsage] = useState<Usage | null>(null);
  const isFile = entry.type === 'file';
  useEffect(() => {
    if (!isFile) return;
    let stale = false;
    fileUsage(fetch, [entry.path]).then(
      map => { if (!stale) setUsage({ path: entry.path, items: map.get(entry.path) ?? [] }); },
      () => { if (!stale) setUsage({ path: entry.path, failed: true }); },
    );
    return () => { stale = true; };
  }, [fetch, entry.path, isFile]);
  const current = usage?.path === entry.path ? usage : null;
  const rows: Array<[string, string]> = [
    [t('filesystem.detailPath'), entry.path],
    [t('filesystem.detailFolder'), parentOf(entry.path)],
    [t('filesystem.detailType'), isFile ? entry.mime ?? kindOf(entry) : t('filesystem.folder')],
    ...(isFile ? [[t('filesystem.detailSize'), `${formatBytes(entry.size, formatNumber)} (${formatNumber(entry.size)} B)`] as [string, string]] : []),
    [t('filesystem.detailModified'), formatDate(entry.modified, { dateStyle: 'medium', timeStyle: 'short' })],
  ];
  return (
    <SidePanel open onClose={onClose} title={baseName(entry.path)}>
      <dl className="space-y-3 text-sm">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-subtle uppercase tracking-wide">{label}</dt>
            <dd className="text-text font-mono text-xs break-all">{value}</dd>
          </div>
        ))}
        {isFile && (
          <div>
            <dt className="text-xs text-subtle uppercase tracking-wide">{t('filesystem.usedBy')}</dt>
            <dd>
              {current === null ? <span className="inline-flex items-center gap-2 text-xs text-muted" role="status"><Spinner />{t('filesystem.loading')}</span>
                : current.failed ? <span className="text-xs text-muted">{t('filesystem.usageUnknown')}</span>
                : current.items!.length === 0 ? <span className="text-xs text-muted">{t('filesystem.notUsed')}</span>
                : <UsageList items={current.items!} />}
            </dd>
          </div>
        )}
      </dl>
    </SidePanel>
  );
}
