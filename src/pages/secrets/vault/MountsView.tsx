import { useCallback, useState } from 'react';
import { API_PAGE_SIZES, Badge, EmptyState, ErrorState, Pagination, SkeletonTable, deleteSecretMount, listSecretMounts, refreshSecretMount, testSecretMount, useAsync, useConfirm } from '@qodalis/console-kit';
import type { SecretBackend, SecretMount } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useClampSearchPage, useSearchPaging } from '../../../hooks/useSearchPaging';
import { useI18n } from '../../../i18n';
import { MountDialog } from './MountDialog';
import { stateVariant, useMountErrorText, useStateLabel } from './mounts';
import { vaultError } from './vaultError';

const SMALL = 'px-2 py-1 text-xs rounded-md bg-control hover:bg-control-hover text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 disabled:cursor-not-allowed';
const TH = 'px-4 py-3 text-left text-xs text-subtle font-medium uppercase tracking-wide';

/**
 * The "Connected vaults" view: every mount, paginated with the page and the size in the URL (`mpage`, `msize`): its folder, backend, state
 * (with the last error), secrets and skipped counts, last refresh, access and origin, and the row actions Test, Refresh now, Edit and Remove.
 * A vault declared in code or by a plugin can be tested and refreshed but neither changed nor removed here.
 */
export function MountsView({ backends, canAdmin, onChanged }: { backends: readonly SecretBackend[]; canAdmin: boolean; onChanged: () => void }) {
  const { t, formatRelative, formatNumber } = useI18n();
  const errorText = useMountErrorText();
  const stateLabel = useStateLabel();
  const { confirm, dialog } = useConfirm();
  const paging = useSearchPaging({ prefix: 'm' });
  const [editing, setEditing] = useState<SecretMount | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const fetcher = useCallback(() => listSecretMounts(consoleKitApi, { page: paging.page + 1, size: paging.pageSize }), [paging.page, paging.pageSize]);
  const list = useAsync(fetcher, [fetcher]);
  useClampSearchPage(paging, list.data?.total);
  const found = (count: number) => t('vaultMounts.testFound', { count });

  const run = async (mount: SecretMount, action: () => Promise<void>) => {
    setBusy(mount.id);
    setNotice(null);
    try {
      await action();
    } catch (e) {
      setNotice({ tone: 'error', text: t('vaultMounts.noticeTest', { path: mount.path, message: errorText(vaultError(e)) }) });
    } finally {
      setBusy(null);
    }
  };
  const test = (mount: SecretMount) => run(mount, async () => {
    const answer = await testSecretMount(consoleKitApi, mount.id);
    const message = answer.message || (answer.ok ? t('vaultMounts.testPassed') : t('vaultMounts.testFailed'));
    const details = [answer.ok && answer.secrets !== undefined ? found(answer.secrets) : '', answer.serverVersion ? `v${answer.serverVersion}` : '', `${answer.latencyMs} ms`].filter(Boolean).join(' · ');
    setNotice({ tone: answer.ok ? 'info' : 'error', text: t('vaultMounts.noticeTest', { path: mount.path, message: `${message} ${details}`.trim() }) });
    void list.refresh();
  });
  const refresh = (mount: SecretMount) => run(mount, async () => {
    const after = await refreshSecretMount(consoleKitApi, mount.id);
    setNotice(after.state === 'ok' || after.state === 'pending'
      ? { tone: 'info', text: t('vaultMounts.noticeRefreshed', { path: mount.path, found: found(after.count) }) }
      : { tone: 'error', text: t('vaultMounts.noticeRefreshFailed', { path: mount.path, message: after.lastError ?? stateLabel(after.state) }) });
    void list.refresh();
    onChanged();
  });
  const remove = (mount: SecretMount) => confirm({
    title: t('vaultMounts.removeTitle', { path: mount.path }),
    message: t('vaultMounts.removeMessage'),
    confirmLabel: t('vaultMounts.removeConfirm'),
    cancelLabel: t('secrets.cancel'),
    tone: 'danger',
    onConfirm: async () => {
      try {
        await deleteSecretMount(consoleKitApi, mount.id);
      } catch (e) {
        throw Object.assign(new Error(errorText(vaultError(e))), { cause: e });
      }
      void list.refresh();
      onChanged();
    },
  });

  if (list.loading && !list.data) return <SkeletonTable rows={4} columns={7} />;
  if (!list.data) return <ErrorState title={t('vaultMounts.loadFailed')} error={list.error} onRetry={list.refetch} />;
  const items = list.data.items;
  const backendName = (mount: SecretMount) => mount.backendTitle ?? backends.find(b => b.id === mount.backend)?.title;
  const reason = (mount: SecretMount) => t(mount.origin === 'plugin' ? 'vaultMounts.originReason_plugin' : 'vaultMounts.originReason_code');
  return (
    <div className="space-y-3">
      {notice && <div role={notice.tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-xs break-words ${notice.tone === 'error' ? 'border-error/40 bg-error/10 text-error' : 'border-info/30 bg-info/[0.06] text-info'}`}>{notice.text}</div>}
      <div className="relative bg-surface border border-border rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={TH}>{t('vaultMounts.colPath')}</th>
              <th scope="col" className={`${TH} hidden sm:table-cell`}>{t('vaultMounts.colBackend')}</th>
              <th scope="col" className={TH}>{t('vaultMounts.colState')}</th>
              <th scope="col" className={`${TH} hidden md:table-cell`}>{t('vaultMounts.colSecrets')}</th>
              <th scope="col" className={`${TH} hidden lg:table-cell`}>{t('vaultMounts.colRefreshed')}</th>
              <th scope="col" className={`${TH} hidden md:table-cell`}>{t('vaultMounts.colAccess')}</th>
              <th scope="col" className={`${TH} hidden lg:table-cell`}>{t('vaultMounts.colOrigin')}</th>
              {canAdmin && <th scope="col" className={TH}><span className="sr-only">{t('secrets.colActions')}</span></th>}
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && <tr><td colSpan={8}><EmptyState message={t('vaultMounts.empty')} /></td></tr>}
            {items.map(mount => {
              const fixed = mount.origin !== 'stored';
              const name = backendName(mount);
              return (
                <tr key={mount.id} className="border-b border-border last:border-0 align-top">
                  <td className="px-4 py-2.5 min-w-0">
                    <span className="font-mono text-xs text-heading break-all">{mount.path}</span>
                    {mount.description && <p className="text-[11px] text-subtle break-words">{mount.description}</p>}
                  </td>
                  <td className="px-4 py-2.5 hidden sm:table-cell text-xs text-text">
                    {name ?? <span className="text-warning">{t('vaultMounts.backendMissing')}</span>}
                  </td>
                  <td className="px-4 py-2.5 space-y-1">
                    <Badge variant={stateVariant(mount.state)} dot>{stateLabel(mount.state)}</Badge>
                    {mount.lastError && mount.state !== 'ok' && <p className="text-[11px] text-error break-words max-w-xs">{mount.lastError}</p>}
                  </td>
                  <td className="px-4 py-2.5 hidden md:table-cell text-xs">
                    <span className="text-text">{formatNumber(mount.count)}</span>
                    {mount.skipped > 0 && <span className="ml-2 text-subtle" title={t('vaultMounts.skippedHint')}>{t('vaultMounts.skipped', { count: mount.skipped })}</span>}
                  </td>
                  <td className="px-4 py-2.5 hidden lg:table-cell text-xs text-muted">
                    {mount.lastRefreshAt ? <time dateTime={mount.lastRefreshAt}>{formatRelative(mount.lastRefreshAt)}</time> : t('vaultMounts.never')}
                  </td>
                  <td className="px-4 py-2.5 hidden md:table-cell text-xs">
                    {mount.writable
                      ? <span className="text-text">{t('vaultMounts.writable')}</span>
                      : <span className="text-text" title={mount.readOnly ? t('vaultMounts.readOnlyByMount') : t('vaultMounts.readOnlyByBackend')}>{t('vaultMounts.readOnlyAccess')}</span>}
                  </td>
                  <td className="px-4 py-2.5 hidden lg:table-cell text-xs text-text">{t(`vaultMounts.origin_${mount.origin}`)}</td>
                  {canAdmin && (
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" className={SMALL} aria-label={t('vaultMounts.ariaTest', { path: mount.path })} disabled={busy === mount.id} onClick={() => void test(mount)}>{t('vaultMounts.actionTest')}</button>
                        <button type="button" className={SMALL} aria-label={t('vaultMounts.ariaRefresh', { path: mount.path })} disabled={busy === mount.id} onClick={() => void refresh(mount)}>{t('vaultMounts.actionRefresh')}</button>
                        <button type="button" className={SMALL} aria-label={t('vaultMounts.ariaEdit', { path: mount.path })} disabled={fixed} title={fixed ? reason(mount) : undefined} onClick={() => setEditing(mount)}>{t('vaultMounts.actionEdit')}</button>
                        <button type="button" className={SMALL} aria-label={t('vaultMounts.ariaRemove', { path: mount.path })} disabled={fixed} title={fixed ? reason(mount) : undefined} onClick={() => void remove(mount)}>{t('vaultMounts.actionRemove')}</button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={API_PAGE_SIZES} />
      {editing && <MountDialog backends={backends} mount={editing} onSaved={() => { void list.refresh(); onChanged(); }} onClose={() => setEditing(null)} />}
      {dialog}
    </div>
  );
}
