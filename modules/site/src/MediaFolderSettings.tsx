import { useEffect, useState } from 'react';
import { ErrorState, FolderTree, Modal, SkeletonText, listRoots, normalizePath, useApi, useConsole, useFsFetch, type FsRoot } from '@qodalis/console-kit';
import { updateSite, type Site } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { Section } from './layout';
import { BUTTON, PRIMARY_BUTTON } from './ui';

/** Picks a folder of the server's file storage: the kit's folder tree (roots at the top), then "Use this folder". */
function FolderPickDialog({ start, onClose, onPick }: { start: string; onClose: () => void; onPick: (folder: string) => void }) {
  const { t } = useI18n();
  const fetch = useFsFetch();
  const [roots, setRoots] = useState<FsRoot[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [folder, setFolder] = useState(start || '');
  useEffect(() => {
    let live = true;
    listRoots(fetch).then(
      found => {
        if (!live) return;
        setRoots(found);
        setFolder(current => current || found[0]?.path || '/');
      },
      err => live && setFailed(err ?? new Error('failed')),
    );
    return () => {
      live = false;
    };
  }, [fetch, attempt]);
  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={t('site.files.folderTitle')}
      actions={
        <>
          <button type="button" className={BUTTON} onClick={onClose}>{t('site.picker.close')}</button>
          <button type="button" className={PRIMARY_BUTTON} disabled={!folder} onClick={() => onPick(normalizePath(folder))}>{t('site.files.folderUse')}</button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-muted">{t('site.files.folderHint')}</p>
        {failed ? (
          <ErrorState title={t('site.media.loadFailed')} error={failed instanceof Error ? failed.message : String(failed)} onRetry={() => { setFailed(null); setAttempt(n => n + 1); }} compact />
        ) : !roots ? (
          <SkeletonText lines={3} label={t('site.media.loading')} />
        ) : (
          <div className="max-h-72 overflow-y-auto rounded-lg border border-border p-2">
            <FolderTree fetch={fetch} roots={roots} selected={folder} onSelect={setFolder} reveal={folder} label={t('site.files.folderTree')} storageKey="qd-site-media-folder-open" />
          </div>
        )}
        <p className="text-sm text-heading break-all" aria-live="polite">{folder ? t('site.files.folderChosen', { path: folder }) : ''}</p>
      </div>
    </Modal>
  );
}

/**
 * Settings → General, "Media": the Files folder that uploads from the site editor go to, shown as a path with Change (a folder pick) and
 * Use the default; the default is explained. Only `site:admin` changes it (the server refuses anyone else), the others see the value.
 */
export default function MediaFolderSettings({ site, canAdmin, onSaved }: { site: Site; canAdmin: boolean; onSaved: (site: Site) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const errorText = useErrorText();
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (mediaFolder: string) => {
    setSaving(true);
    setError(null);
    try {
      const updated = await updateSite(api, site.id, { mediaFolder });
      setPicking(false);
      onSaved(updated);
      notify(t('site.files.folderSaved'), 'success');
    } catch (err) {
      setPicking(false);
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title={t('site.files.folderSection')} description={t('site.files.folderDescription')} settings>
      <div className="space-y-2">
        {site.mediaFolder ? (
          <p className="text-sm text-heading break-all font-mono" data-testid="media-folder">{site.mediaFolder}</p>
        ) : (
          <>
            <p className="text-sm text-heading" data-testid="media-folder">{t('site.files.folderDefault')}</p>
            {site.mediaFolderResolved ? <p className="text-sm text-heading break-all font-mono" data-testid="media-folder-resolved">{site.mediaFolderResolved}</p> : null}
            {site.mediaFolderResolved === null ? <p role="note" className="text-xs text-warning">{t('site.files.folderNoRoot')}</p> : <p className="text-xs text-muted">{t('site.files.folderDefaultHint')}</p>}
          </>
        )}
        {!canAdmin && <p role="note" className="text-xs text-muted">{t('site.files.folderAdminOnly')}</p>}
        {canAdmin && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} disabled={saving} onClick={() => setPicking(true)}>{t('site.files.folderChange')}</button>
            {site.mediaFolder && <button type="button" className={BUTTON} disabled={saving} onClick={() => void save('')}>{t('site.files.folderReset')}</button>}
          </div>
        )}
        {error && <p role="alert" className="text-xs text-error break-words">{error}</p>}
      </div>
      {picking && <FolderPickDialog start={site.mediaFolder} onClose={() => setPicking(false)} onPick={folder => void save(folder)} />}
    </Section>
  );
}
