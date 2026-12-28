import { useMemo, useState } from 'react';
import { FormDialog, FormField, INPUT_CLASS, SelectField, downloadBlob, exportSecrets, previewImport, previewRestore, required, runImport, runRestore, useForm } from '@qodalis/console-kit';
import type { FormRules, Rule, SecretFolder, TransferResult, TransferRow } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useI18n } from '../../../i18n';
import { MIN_PASSPHRASE, passphraseStrength } from './passphrase';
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

type TransferValues = { fileName: string; content: string; folder: string; conflict: 'skip' | 'overwrite'; passphrase: string; confirmed: boolean };

/** The default choice of a row: new ones always, existing ones only when they may be overwritten. */
const defaultPick = (row: TransferRow, overwrite: boolean) => row.action === 'create' || (row.action === 'update' && overwrite);

/**
 * Import (a `.env` or JSON file) and Restore (a backup file and its passphrase): choose the file, preview what each entry would do
 * (names, types and the action, never a value), choose the rows, then write them. The file's text and the passphrase live in
 * this dialog's state only: never in the URL, a log or the storage.
 */
export function TransferDialog({ mode, folders, env, onDone, onClose }: { mode: 'import' | 'restore'; folders: readonly SecretFolder[]; env?: string; onDone: (message: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const errorText = useVaultErrorText();
  const restoring = mode === 'restore';
  const [rows, setRows] = useState<TransferRow[] | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const initial = useMemo<TransferValues>(() => ({ fileName: '', content: '', folder: TOP, conflict: 'skip', passphrase: '', confirmed: false }), []);
  const overwrite = (v: TransferValues) => restoring || v.conflict === 'overwrite';
  const chosen = (v: TransferValues) => (rows ?? []).filter(row => row.action !== 'invalid' && row.action !== 'same' && (picked[row.name] ?? defaultPick(row, overwrite(v))));
  const rules: FormRules<TransferValues> = {
    content: required<string, TransferValues>(),
    passphrase: ((v: string) => (restoring && v === '' ? { key: 'formRequired' } : null)) as Rule<string, TransferValues>,
    confirmed: ((v: boolean, all: TransferValues) => (restoring && rows && chosen(all).some(row => row.action === 'update') && !v ? { key: 'formRequired' } : null)) as Rule<boolean, TransferValues>,
  };
  const form = useForm<TransferValues>({ initial, rules });
  const v = form.values;
  const picks = chosen(v);
  const overwrites = picks.filter(row => row.action === 'update').length;
  const forget = () => { setRows(null); setPicked({}); form.setValue('confirmed', false); };
  const format = v.fileName.toLowerCase().endsWith('.json') ? 'json' as const : 'env' as const;
  const request = { format, content: v.content, ...(v.folder !== TOP ? { folder: v.folder } : {}), ...(env ? { env } : {}) };

  const fail = (e: unknown) => {
    const error = vaultError(e);
    form.setSubmitError(restoring && (error.code === 'restore_failed' || error.status === 400) ? t('vaultAdmin.restoreFailed') : errorText(error));
  };
  const summary = (result: TransferResult) => t(restoring ? 'vaultAdmin.restored' : 'vaultAdmin.imported', { created: result.created ?? 0, updated: result.updated ?? 0 });
  const submit = async (values: TransferValues) => {
    try {
      if (rows === null) {
        const found = await (restoring ? previewRestore(consoleKitApi, { content: values.content, passphrase: values.passphrase }) : previewImport(consoleKitApi, request));
        setRows(found);
        setPicked({});
        return;
      }
      const names = picks.map(row => row.name);
      const result = restoring
        ? await runRestore(consoleKitApi, { content: values.content, passphrase: values.passphrase, names })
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
  const folderOptions = [{ value: TOP, label: t('vaultAdmin.topLevel') }, ...userFolders(folders).map(path => ({ value: path, label: path }))];
  const label = (action: TransferRow['action']) => t(`vaultAdmin.row_${action}`);
  const submitLabel = rows === null ? t('vaultAdmin.preview') : t(restoring ? 'vaultAdmin.restoreN' : 'vaultAdmin.importN', { count: picks.length });

  return (
    <FormDialog
      title={restoring ? t('vaultAdmin.restoreTitle') : t('vaultAdmin.importTitle')} size="lg" onClose={onClose} form={form} onSubmit={submit}
      labels={{ content: restoring ? t('vaultAdmin.backupFile') : t('vaultAdmin.file'), passphrase: t('vaultAdmin.passphrase'), confirmed: t('vaultAdmin.confirm') }}
      submitLabel={submitLabel} cancelLabel={t('secrets.cancel')} submitDisabled={rows !== null && picks.length === 0}
    >
      <p className="text-xs text-muted">{restoring ? t('vaultAdmin.restoreIntro') : t('vaultAdmin.importIntro')}</p>
      <FormField form={form} name="content" label={restoring ? t('vaultAdmin.backupFile') : t('vaultAdmin.file')} hint={v.fileName || (restoring ? t('vaultAdmin.backupHint') : t('vaultAdmin.fileHint'))} required>
        {props => <input id={props.id} type="file" accept={restoring ? '.qcli,application/json' : '.env,.json,.txt,text/plain,application/json'} aria-describedby={props['aria-describedby']} onBlur={props.onBlur}
          onChange={e => void chooseFile(e.target.files?.[0])} className="block w-full text-xs text-text file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-control file:text-text" />}
      </FormField>
      {restoring && (
        <FormField form={form} name="passphrase" label={t('vaultAdmin.passphrase')} required>
          {props => <input {...props} type="password" autoComplete="off" className={INPUT_CLASS} onChange={e => { forget(); props.onChange(e); }} />}
        </FormField>
      )}
      {!restoring && (
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField form={form} name="folder" label={t('vaultAdmin.folder')} options={folderOptions} onValueChange={forget} />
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
      )}
      {rows !== null && (
        rows.length === 0 ? <p className="text-xs text-subtle">{t('vaultAdmin.nothingToImport')}</p> : (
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
                {rows.map(row => {
                  const selectable = row.action === 'create' || row.action === 'update';
                  return (
                    <tr key={row.name} className="border-b border-border last:border-0">
                      <td className="px-3 py-1.5">
                        <input type="checkbox" className="accent-primary" aria-label={t('vaultAdmin.chooseNamed', { name: row.name })} disabled={!selectable}
                          checked={selectable && (picked[row.name] ?? defaultPick(row, overwrite(v)))} onChange={e => setPicked(prev => ({ ...prev, [row.name]: e.target.checked }))} />
                      </td>
                      <td className="px-3 py-1.5 font-mono break-all text-heading">{row.name}</td>
                      <td className="px-3 py-1.5 text-text">{t(`vault.type_${row.type}`)}</td>
                      <td className={`px-3 py-1.5 ${row.action === 'invalid' ? 'text-error' : row.action === 'update' ? 'text-warning' : 'text-text'}`}>{row.action === 'invalid' ? (row.reason || label('invalid')) : label(row.action)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      )}
      {restoring && rows !== null && overwrites > 0 && (
        <label className="flex items-start gap-2 text-xs text-text">
          <input type="checkbox" className="mt-0.5 accent-primary" checked={v.confirmed} onChange={e => form.setValue('confirmed', e.target.checked)} />
          <span>{t('vaultAdmin.confirmOverwrite', { count: overwrites })}</span>
        </label>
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
      const file = await exportSecrets(consoleKitApi, { ...(values.scope !== ALL ? { paths: [values.scope] } : {}), passphrase: values.passphrase, history: values.history });
      downloadBlob(new Blob([JSON.stringify(file)], { type: 'application/vnd.qcli.secrets' }), `secrets-${new Date().toISOString().slice(0, 10)}.qcli`);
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
      <label className="flex items-start gap-2 text-xs text-text">
        <input type="checkbox" className="mt-0.5 accent-primary" checked={v.history} onChange={e => form.setValue('history', e.target.checked)} />
        <span>{t('vaultAdmin.includeHistory')}</span>
      </label>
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
