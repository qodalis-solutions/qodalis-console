import { useState } from 'react';
import {
  ConfirmDialog, FolderTree, FormDialog, FormField, INPUT_CLASS, Modal, custom, parentOf, pathIn, renameEntry, removeEntries, required,
  useConsole, useForm, useTranslations, validName, writeText, type FsFetch, type FsItemResult, type FsRoot, type FsUsage,
} from '@qodalis/console-kit';
import { messages } from './messages';

/** Rename: a name that follows the server's name rules, Rename disabled while it is blank, invalid or unchanged. */
export function RenameDialog({ fetch, path, name, onClose, onDone }: { fetch: FsFetch; path: string; name: string; onClose: () => void; onDone: (newPath: string) => void }) {
  const { t } = useTranslations(messages);
  const form = useForm({
    initial: { name },
    rules: { name: [required(), custom<string>(value => (validName(value) ? (value === name ? t('filesystem.sameName') : null) : t('filesystem.invalidName')))] },
  });
  return (
    <FormDialog
      onClose={onClose}
      title={t('filesystem.renameTitle', { name })}
      form={form}
      onSubmit={async ({ name: next }) => {
        const result = await renameEntry(fetch, path, next);
        onDone(result.path ?? pathIn(parentOf(path), next));
      }}
      labels={{ name: t('filesystem.newName') }}
      submitLabel={t('filesystem.rename')}
      cancelLabel={t('filesystem.cancel')}
    >
      <FormField form={form} name="name" label={t('filesystem.newName')} required>
        {p => <input {...p} type="text" autoFocus autoComplete="off" spellCheck={false} onFocus={e => { const dot = name.lastIndexOf('.'); e.currentTarget.setSelectionRange(0, dot > 0 ? dot : name.length); }} className={INPUT_CLASS} />}
      </FormField>
    </FormDialog>
  );
}

/** A new empty text file: the name follows the server's rules; it is created only if the name is free (`If-None-Match: *`). */
export function NewFileDialog({ fetch, folder, onClose, onDone }: { fetch: FsFetch; folder: string; onClose: () => void; onDone: (path: string) => void }) {
  const { t } = useTranslations(messages);
  const form = useForm({ initial: { name: '' }, rules: { name: [required(), custom<string>(value => (validName(value) ? null : t('filesystem.invalidName')))] } });
  return (
    <FormDialog
      onClose={onClose}
      title={t('filesystem.newFile')}
      form={form}
      onSubmit={async ({ name }) => {
        const path = pathIn(folder, name);
        await writeText(fetch, path, '', { ifNoneMatch: true });
        onDone(path);
      }}
      labels={{ name: t('filesystem.fileName') }}
      submitLabel={t('filesystem.create')}
      cancelLabel={t('filesystem.cancel')}
    >
      <FormField form={form} name="name" label={t('filesystem.fileName')} required>
        {p => <input {...p} type="text" autoFocus autoComplete="off" spellCheck={false} className={INPUT_CLASS} />}
      </FormField>
    </FormDialog>
  );
}

/** The name of the file the unsaved text of a file that is gone is saved as (in the same folder; never replaces a file). */
export function SaveAsDialog({ name: initial, onClose, onSave }: { name: string; onClose: () => void; onSave: (name: string) => Promise<void> }) {
  const { t } = useTranslations(messages);
  const form = useForm({ initial: { name: initial }, rules: { name: [required(), custom<string>(value => (validName(value) ? null : t('filesystem.invalidName')))] } });
  return (
    <FormDialog
      onClose={onClose}
      title={t('filesystem.saveAsTitle')}
      form={form}
      onSubmit={async ({ name }) => onSave(name)}
      labels={{ name: t('filesystem.fileName') }}
      submitLabel={t('filesystem.saveAs')}
      cancelLabel={t('filesystem.cancel')}
    >
      <FormField form={form} name="name" label={t('filesystem.fileName')} required>
        {p => <input {...p} type="text" autoFocus autoComplete="off" spellCheck={false} className={INPUT_CLASS} />}
      </FormField>
    </FormDialog>
  );
}

/** Where to move or copy: the folder tree; the button stays disabled until a folder other than the sources' own is chosen. */
export function DestinationDialog({ fetch, roots, action, paths, start, onClose, onChoose }: {
  fetch: FsFetch; roots: readonly FsRoot[]; action: 'move' | 'copy'; paths: readonly string[]; start: string; onClose: () => void; onChoose: (folder: string) => Promise<void>;
}) {
  const { t, formatNumber } = useTranslations(messages);
  const [folder, setFolder] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sameFolder = paths.every(p => parentOf(p) === folder);
  // A folder cannot go into itself or below itself
  const inside = paths.some(p => folder === p || folder.startsWith(`${p}/`));
  const writable = roots.find(r => folder === r.path || folder.startsWith(r.path === '/' ? '/' : `${r.path}/`))?.writable !== false;
  const invalid = inside || (action === 'move' && sameFolder) || !writable;
  const reason = inside ? t('filesystem.destInside') : !writable ? t('filesystem.destReadOnly') : action === 'move' && sameFolder ? t('filesystem.destSame') : '';
  async function run() {
    setBusy(true);
    setError(null);
    try {
      await onChoose(folder);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('filesystem.actionFailed'));
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={t(action === 'move' ? 'filesystem.moveTitle' : 'filesystem.copyTitle', { count: formatNumber(paths.length) })}
      size="md"
      actions={
        <>
          <button type="button" onClick={onClose} disabled={busy} className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg disabled:opacity-50">{t('filesystem.cancel')}</button>
          <button type="button" onClick={() => void run()} disabled={busy || invalid} title={reason || undefined} className="px-3 py-1.5 text-xs bg-primary hover:bg-primary/90 text-on-primary rounded-lg disabled:opacity-50 disabled:cursor-not-allowed">
            {busy ? t('filesystem.working') : t(action === 'move' ? 'filesystem.moveHere' : 'filesystem.copyHere')}
          </button>
        </>
      }
    >
      <p className="text-xs text-subtle mb-2">{t('filesystem.destination')}: <span className="font-mono text-text">{folder}</span></p>
      <div className="max-h-72 overflow-y-auto border border-border rounded-lg p-1.5 bg-surface">
        <FolderTree fetch={fetch} roots={roots} selected={folder} onSelect={setFolder} reveal={start} storageKey="qd-files-destination-open" label={t('filesystem.folders')} />
      </div>
      {reason && <p className="text-xs text-warning mt-2" role="note">{reason}</p>}
      {error && <p className="text-xs text-error mt-2" role="alert">{error}</p>}
    </Modal>
  );
}

/** A link a server plugin gave is followed only when it is a path of this Console (`/x/...`), never a scheme or another origin. */
export function safeLink(link: string | undefined): string | undefined {
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
  return link && /^\/(?![/\\])/.test(link) && !/[\u0000-\u001f]/.test(link) ? link : undefined;
}

function UsageItem({ u }: { u: FsUsage }) {
  const { navigate } = useConsole();
  const link = safeLink(u.link);
  return (
    <>
      <span className="text-subtle">{u.plugin}: </span>
      {link ? <a href={link} onClick={e => { e.preventDefault(); navigate(link); }} className="text-accent hover:underline">{u.label}</a> : <span className="text-text">{u.label}</span>}
    </>
  );
}

/**
 * Where a file is used: the plugin and the thing that uses it, linking to it in the Console. For a folder (`forPath`), the usages
 * come with the used file inside it (`path`) and are grouped by that file.
 */
export function UsageList({ items, forPath }: { items: readonly FsUsage[]; forPath?: string }) {
  const groups = new Map<string, FsUsage[]>();
  for (const u of items) groups.set(u.path && u.path !== forPath ? u.path : '', [...(groups.get(u.path && u.path !== forPath ? u.path : '') ?? []), u]);
  return (
    <ul className="mt-1 space-y-1 text-xs">
      {[...groups].map(([file, list]) => (
        <li key={file}>
          {file && <span className="block font-mono text-heading break-all">{file}</span>}
          <ul className={`space-y-0.5 ${file ? 'ml-3' : ''}`}>
            {list.map((u, i) => <li key={`${u.plugin}-${u.label}-${i}`}><UsageItem u={u} /></li>)}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/**
 * Deleting: asks once; names that are used somewhere (answered `in_use`) are listed with where, and are deleted only when the
 * person confirms again ("Delete anyway": `force`). Other failures stay listed; what was deleted is reported through `onDone`.
 */
export function DeleteDialog({ fetch, paths, names, hasFolder, onClose, onDone }: {
  fetch: FsFetch; paths: readonly string[]; names: readonly string[]; hasFolder: boolean; onClose: () => void; onDone: (deleted: string[]) => void;
}) {
  const { t, formatNumber } = useTranslations(messages);
  const [used, setUsed] = useState<FsItemResult[] | null>(null);
  const [failed, setFailed] = useState<FsItemResult[]>([]);
  const [done, setDone] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const count = paths.length;

  async function run(targets: readonly string[], force: boolean) {
    setBusy(true);
    setError(null);
    try {
      const results = await removeEntries(fetch, [...targets], { recursive: true, force });
      const deleted = [...done, ...results.filter(r => !r.error && !r.code).map(r => r.from ?? '')].filter(Boolean);
      const inUse = results.filter(r => r.code === 'in_use');
      const others = results.filter(r => (r.error || r.code) && r.code !== 'in_use');
      setDone(deleted);
      setFailed(prev => [...prev.filter(p => !targets.includes(p.from ?? '')), ...others]);
      if (inUse.length > 0) { setUsed(inUse); setBusy(false); return; }
      if (others.length > 0) { setUsed(null); setBusy(false); onDone(deleted); return; }
      onDone(deleted);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('filesystem.deleteFailed'));
      setBusy(false);
    }
  }

  if (used) {
    return (
      <ConfirmDialog
        open
        tone="danger"
        size="md"
        title={t('filesystem.inUseTitle')}
        message={(
          <div className="space-y-3">
            <p>{t('filesystem.inUseMessage', { count: formatNumber(used.length) })}</p>
            <ul className="space-y-2 max-h-60 overflow-y-auto">
              {used.map(item => (
                <li key={item.from}>
                  <span className="font-mono text-heading break-all">{item.from}</span>
                  <UsageList items={item.usages ?? []} forPath={item.from} />
                </li>
              ))}
            </ul>
          </div>
        )}
        confirmLabel={t('filesystem.deleteAnyway')}
        busyLabel={t('filesystem.deleting')}
        busy={busy}
        error={error}
        onConfirm={() => run(used.map(u => u.from ?? ''), true)}
        onCancel={() => { onDone(done); onClose(); }}
      />
    );
  }
  if (failed.length > 0) {
    return (
      <ConfirmDialog
        open
        title={t('filesystem.deleteFailed')}
        message={(
          <ul className="space-y-1 text-sm">
            {failed.map(f => <li key={f.from}><span className="font-mono text-heading break-all">{f.from}</span>: {f.error ?? f.code}</li>)}
          </ul>
        )}
        confirmLabel={t('filesystem.close')}
        cancelLabel={t('filesystem.close')}
        onConfirm={() => { onClose(); }}
        onCancel={onClose}
      />
    );
  }
  return (
    <ConfirmDialog
      open
      tone="danger"
      title={t('filesystem.confirmDeleteTitle')}
      message={(
        <div className="space-y-2">
          <p>{count === 1 ? t('filesystem.confirmDelete', { name: names[0] }) : t('filesystem.confirmDeleteMany', { count: formatNumber(count) })}</p>
          {count > 1 && <ul className="text-xs font-mono text-muted max-h-32 overflow-y-auto">{names.slice(0, 20).map(n => <li key={n} className="truncate">{n}</li>)}{names.length > 20 && <li>…</li>}</ul>}
          {hasFolder && <p className="text-xs text-subtle">{t('filesystem.deleteDirNote')}</p>}
        </div>
      )}
      confirmLabel={t('filesystem.delete')}
      busyLabel={t('filesystem.deleting')}
      busy={busy}
      error={error}
      onConfirm={() => run(paths, false)}
      onCancel={onClose}
    />
  );
}
