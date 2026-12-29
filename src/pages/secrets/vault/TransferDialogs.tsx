import { RESTORE_FILE_ACCEPT } from '../../../upgrade/legacyFileTypes';
import { useMemo, useState } from 'react';
import { FormDialog, FormField, INPUT_CLASS, SelectField, Switch, Checkbox, downloadBlob, previewImport, previewRestore, required, runImport, runRestore, useForm } from '@qodalis/console-kit';
import type { FormRules, Rule, RestorePreview, SecretFolder, TransferPreview, TransferResult, TransferRow } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { exportSecretsFile } from '../../../api/secretsExport';
import { useI18n } from '../../../i18n';
import { MIN_PASSPHRASE, passphraseStrength } from './passphrase';
import { joinPath, validateSecretPath } from './secretName';
import { usePathMessage } from './FolderDialogs';
import { useVaultErrorText } from './useVaultErrorText';
import { vaultError } from './vaultError';

const TOP = '/';
const ALL = '*';

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

const userFolders = (folders: readonly SecretFolder[]) => folders.filter(folder => !folder.builtin).map(folder => folder.path).sort();

type TransferValues = { fileName: string; content: string; folder: string; conflict: 'skip' | 'overwrite'; passphrase: string; confirmed: boolean; asOne: boolean; secretName: string; keepNames: boolean };

/** The default choice of a row: new ones always, existing ones only when they may be overwritten. */
const defaultPick = (row: TransferRow, overwrite: boolean) => row.action === 'create' || (row.action === 'update' && overwrite);

/** "1 new · 2 to overwrite · 1 unchanged · 0 invalid": the server's own counts of the preview. */
function CountsLine({ counts }: { counts: TransferPreview['counts'] }) {
  const { t } = useI18n();
  return <p className="text-xs text-muted">{t('vaultAdmin.counts', { create: counts.create, update: counts.update, same: counts.same, invalid: counts.invalid })}</p>;
}

/**
 * Import (a `.env` or JSON file) and Restore (a backup file and its passphrase): choose the file, preview what each entry would do
 * (names, types and the action, never a value), choose the rows, then write them. The file's text and the passphrase live in
 * this dialog's state only: never in the URL, a log or the storage.
 */
export function TransferDialog({ mode, folders, env, onDone, onClose }: { mode: 'import' | 'restore'; folders: readonly SecretFolder[]; env?: string; onDone: (message: string) => void; onClose: () => void }) {
  const { t, formatDate } = useI18n();
  const errorText = useVaultErrorText();
  const pathMessage = usePathMessage();
  const restoring = mode === 'restore';
  const [preview, setPreview] = useState<(TransferPreview & Partial<RestorePreview>) | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const rows = preview?.items ?? null;
  const initial = useMemo<TransferValues>(() => ({ fileName: '', content: '', folder: TOP, conflict: 'skip', passphrase: '', confirmed: false, asOne: false, secretName: '', keepNames: false }), []);
  const overwrite = (v: TransferValues) => restoring || v.conflict === 'overwrite';
  const chosen = (v: TransferValues) => (rows ?? []).filter(row => row.action !== 'invalid' && row.action !== 'same' && (picked[row.name] ?? defaultPick(row, overwrite(v))));
  const rules: FormRules<TransferValues> = {
    content: required<string, TransferValues>(),
    passphrase: ((v: string) => (restoring && v === '' ? { key: 'formRequired' } : null)) as Rule<string, TransferValues>,
    secretName: ((v: string, all: TransferValues) => (restoring || !all.asOne ? null : v.trim() === '' ? { key: 'formRequired' } : (() => { const path = joinPath(all.folder === TOP ? '' : all.folder, v.trim()); const why = validateSecretPath(path); return why ? pathMessage(why, path, 'secret') : null; })())) as Rule<string, TransferValues>,
    confirmed: ((v: boolean, all: TransferValues) => (restoring && rows && chosen(all).some(row => row.action === 'update') && !v ? { key: 'formRequired' } : null)) as Rule<boolean, TransferValues>,
  };
  const form = useForm<TransferValues>({ initial, rules });
  const v = form.values;
  const picks = chosen(v);
  const overwrites = picks.filter(row => row.action === 'update').length;
  const forget = () => { setPreview(null); setPicked({}); form.setValue('confirmed', false); };
  const format = v.fileName.toLowerCase().endsWith('.json') ? 'json' as const : 'env' as const;
  const request = {
    format, content: v.content, ...(v.folder !== TOP ? { folder: v.folder } : {}), ...(env ? { env } : {}),
    ...(v.asOne ? { type: 'keyvalue' as const, name: v.secretName.trim() } : v.keepNames ? { keepNames: true } : {}),
  };

  const fail = (e: unknown) => form.setSubmitError(errorText(vaultError(e)));
  const summary = (result: TransferResult) => t(restoring ? 'vaultAdmin.restored' : 'vaultAdmin.imported', { created: result.created, updated: result.updated, same: result.same });
  const submit = async (values: TransferValues) => {
    try {
      if (rows === null) {
        setPreview(await (restoring ? previewRestore(consoleKitApi, { file: values.content, passphrase: values.passphrase }) : previewImport(consoleKitApi, request)));
        setPicked({});
        return;
      }
      // The server takes the names: a secret with values for several environments is one name
      const names = [...new Set(picks.map(row => row.name))];
      const result = restoring
        ? await runRestore(consoleKitApi, { file: values.content, passphrase: values.passphrase, names })
        : await runImport(consoleKitApi, { ...request, names });
      onDone(summary(result));
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  const chooseFile = async (file: File | undefined) => {
    forget();
    if (!file) { form.setValues({ fileName: '', content: '' }); return; }
    try {
      form.setValues({ fileName: file.name, content: await readAsText(file) });
    } catch {
      form.setValues({ fileName: '', content: '' });
      form.setSubmitError(t('vaultAdmin.fileUnreadable'));
    }
  };
  // Nothing can be imported into the folder of a connected vault (the server answers 409 `mounted`)
  const hasMounted = folders.some(folder => folder.mount);
  const folderOptions = [{ value: TOP, label: t('vaultAdmin.topLevel') }, ...userFolders(folders.filter(folder => !folder.mount)).map(path => ({ value: path, label: path }))];
  const label = (action: TransferRow['action']) => t(`vaultAdmin.row_${action}`);
  const submitLabel = rows === null ? t('vaultAdmin.preview') : t(restoring ? 'vaultAdmin.restoreN' : 'vaultAdmin.importN', { count: picks.length });

  return (
    <FormDialog
      title={restoring ? t('vaultAdmin.restoreTitle') : t('vaultAdmin.importTitle')} size="lg" onClose={onClose} form={form} onSubmit={submit}
      labels={{ content: restoring ? t('vaultAdmin.backupFile') : t('vaultAdmin.file'), passphrase: t('vaultAdmin.passphrase'), confirmed: t('vaultAdmin.confirm'), secretName: t('vaultAdmin.secretName') }}
      submitLabel={submitLabel} cancelLabel={t('secrets.cancel')} submitDisabled={rows !== null && picks.length === 0}
    >
      <p className="text-xs text-muted">{restoring ? t('vaultAdmin.restoreIntro') : t('vaultAdmin.importIntro')}</p>
      {restoring && preview?.historyRestored !== true && <p className="text-xs text-warning">{t('vaultAdmin.noHistoryRestored')}</p>}
      <FormField form={form} name="content" label={restoring ? t('vaultAdmin.backupFile') : t('vaultAdmin.file')} hint={v.fileName || (restoring ? t('vaultAdmin.backupHint') : t('vaultAdmin.fileHint'))} required>
        {props => <input id={props.id} type="file" accept={restoring ? RESTORE_FILE_ACCEPT : '.env,.json,.txt,text/plain,application/json'} aria-describedby={props['aria-describedby']} onBlur={props.onBlur}
          onChange={e => void chooseFile(e.target.files?.[0])} className="block w-full text-xs text-text file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-control file:text-text" />}
      </FormField>
      {restoring && (
        <FormField form={form} name="passphrase" label={t('vaultAdmin.passphrase')} required>
          {props => <input {...props} type="password" autoComplete="off" className={INPUT_CLASS} onChange={e => { forget(); props.onChange(e); }} />}
        </FormField>
      )}
      {!restoring && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField form={form} name="folder" label={t('vaultAdmin.folder')} options={folderOptions} onValueChange={forget} hint={hasMounted ? t('vaultMounts.importMountedHint') : undefined} />
            <fieldset className="space-y-1 text-xs">
              <legend className="text-muted">{t('vaultAdmin.conflict')}</legend>
              {(['skip', 'overwrite'] as const).map(choice => (
                <label key={choice} className="flex items-start gap-2 text-text">
                  <input type="radio" name={`${form.formId}-conflict`} className="mt-0.5 accent-primary" checked={v.conflict === choice} onChange={() => { form.setValue('conflict', choice); setPicked({}); form.setValue('confirmed', false); }} />
                  <span>{t(`vaultAdmin.conflict_${choice}`)}</span>
                </label>
              ))}
            </fieldset>
          </div>
          <Switch className="text-xs" checked={v.asOne} onChange={on => { form.setValue('asOne', on); forget(); }} label={t('vaultAdmin.asOneSecret')} />
          {v.asOne ? (
            <FormField form={form} name="secretName" label={t('vaultAdmin.secretName')} hint={t('vaultAdmin.secretNameHint')} required>
              {props => <input {...props} autoComplete="off" spellCheck={false} className={`${INPUT_CLASS} font-mono`} onChange={e => { forget(); props.onChange(e); }} />}
            </FormField>
          ) : (
            <Checkbox className="text-xs" checked={v.keepNames} onChange={on => { form.setValue('keepNames', on); forget(); }} label={t('vaultAdmin.keepNames')} />
          )}
        </div>
      )}
      {preview !== null && rows !== null && (
        rows.length === 0 ? <p className="text-xs text-subtle">{t('vaultAdmin.nothingToImport')}</p> : (
          <div className="space-y-2">
            {restoring && preview.exportedAt && <p className="text-xs text-muted">{t('vaultAdmin.fileMade', { date: formatDate(preview.exportedAt) })}</p>}
            <CountsLine counts={preview.counts} />
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-left text-subtle">
                    <th scope="col" className="px-3 py-2 w-8"><span className="sr-only">{t('vaultAdmin.choose')}</span></th>
                    <th scope="col" className="px-3 py-2">{t('secrets.colName')}</th>
                    <th scope="col" className="px-3 py-2">{t('vault.colType')}</th>
                    <th scope="col" className="px-3 py-2">{t('vaultAdmin.result')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const selectable = row.action === 'create' || row.action === 'update';
                    return (
                      <tr key={index} className="border-b border-border last:border-0">
                        <td className="px-3 py-1.5">
                          <input type="checkbox" className="accent-primary" aria-label={t('vaultAdmin.chooseNamed', { name: row.environment ? `${row.name} (${row.environment})` : row.name })} disabled={!selectable}
                            checked={selectable && (picked[row.name] ?? defaultPick(row, overwrite(v)))} onChange={e => setPicked(prev => ({ ...prev, [row.name]: e.target.checked }))} />
                        </td>
                        <td className="px-3 py-1.5 font-mono break-all text-heading">
                          {row.name}
                          {row.originalName && row.originalName !== row.name && <span className="block font-sans text-[11px] text-muted">{t('vaultAdmin.wasName', { name: row.originalName })}</span>}
                          {row.environment && <span className="ml-2 font-sans text-[11px] text-muted">{t('vaultAdmin.forEnv', { env: row.environment })}</span>}
                        </td>
                        <td className="px-3 py-1.5 text-text">{t(`vault.type_${row.type}`)}</td>
                        <td className={`px-3 py-1.5 ${row.action === 'invalid' ? 'text-error' : row.action === 'update' ? 'text-warning' : 'text-text'}`}>{row.action === 'invalid' ? (row.reason || label('invalid')) : label(row.action)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}
      {restoring && rows !== null && overwrites > 0 && (
        <Checkbox className="text-xs" checked={v.confirmed} onChange={on => form.setValue('confirmed', on)} label={t('vaultAdmin.confirmOverwrite', { count: overwrites })} />
      )}
    </FormDialog>
  );
}

type ExportValues = { scope: string; history: boolean; passphrase: string; again: string };

/** Export: a folder or everything, a passphrase typed twice (12 characters, with a strength hint), and the encrypted file as a download. */
export function ExportDialog({ folders, onDone, onClose }: { folders: readonly SecretFolder[]; onDone: (message: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const errorText = useVaultErrorText();
  const initial = useMemo<ExportValues>(() => ({ scope: ALL, history: false, passphrase: '', again: '' }), []);
  const tooShort = t('vaultAdmin.passphraseShort', { count: MIN_PASSPHRASE });
  const rules: FormRules<ExportValues> = {
    passphrase: [required<string, ExportValues>(), ((v: string) => (v.length < MIN_PASSPHRASE ? tooShort : null)) as Rule<string, ExportValues>],
    again: [required<string, ExportValues>(), ((v: string, all: ExportValues) => (v !== all.passphrase ? t('vaultAdmin.passphraseDiffer') : null)) as Rule<string, ExportValues>],
  };
  const form = useForm<ExportValues>({ initial, rules });
  const v = form.values;
  const hint = v.passphrase === '' ? t('vaultAdmin.passphraseHint', { count: MIN_PASSPHRASE })
    : v.passphrase.length < MIN_PASSPHRASE ? tooShort : t('vaultAdmin.strength', { level: t(`vaultAdmin.strength_${passphraseStrength(v.passphrase)}`) });
  const options = [{ value: ALL, label: t('vault.allSecrets') }, ...userFolders(folders).map(path => ({ value: path, label: path }))];
  const labels = { passphrase: t('vaultAdmin.passphrase'), again: t('vaultAdmin.passphraseAgain') };

  const save = async (values: ExportValues) => {
    try {
      const { file, filename, type } = await exportSecretsFile({ ...(values.scope !== ALL ? { paths: [values.scope] } : {}), passphrase: values.passphrase, history: values.history });
      downloadBlob(new Blob([file], { type }), filename);
      onDone(t('vaultAdmin.exported'));
      onClose();
    } catch (e) {
      form.setSubmitError(errorText(vaultError(e)));
    }
  };
  return (
    <FormDialog title={t('vaultAdmin.exportTitle')} size="md" onClose={onClose} form={form} onSubmit={save} labels={labels} submitLabel={t('vaultAdmin.export')} cancelLabel={t('secrets.cancel')}>
      <p className="text-xs text-muted">{t('vaultAdmin.exportIntro')}</p>
      <SelectField form={form} name="scope" label={t('vaultAdmin.whatToExport')} options={options} />
      <Checkbox className="text-xs" checked={v.history} onChange={on => form.setValue('history', on)} label={t('vaultAdmin.includeHistory')} />
      <FormField form={form} name="passphrase" label={labels.passphrase} hint={hint} required>
        {props => <input {...props} type="password" autoComplete="new-password" className={INPUT_CLASS} />}
      </FormField>
      <FormField form={form} name="again" label={labels.again} hint={v.again !== '' && v.again !== v.passphrase ? t('vaultAdmin.passphraseDiffer') : undefined} required>
        {props => <input {...props} type="password" autoComplete="new-password" className={INPUT_CLASS} />}
      </FormField>
      <p className="text-xs text-warning">{t('vaultAdmin.exportNote')}</p>
    </FormDialog>
  );
}
