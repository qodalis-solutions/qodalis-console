import { useCallback, useMemo } from 'react';
import { ErrorState, FormDialog, FormField, INPUT_CLASS, Modal, Spinner, getSecretFolder, putSecretFolder, renameSecretFolder, required, useAsync, useForm, Switch } from '@qodalis/console-kit';
import type { EffectiveRule, FormRules, Rule, SecretFolderRecord, SecretFolderRename } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useI18n } from '../../../i18n';
import { AccessCheck } from './AccessCheck';
import { InheritedRules, RuleRowsEditor, fromRows, incomplete, toRows, type RuleRow } from './RulesEditor';
import { MAX_SEGMENTS, validateSecretPath, type PathProblem } from './secretName';
import { useVaultErrorText } from './useVaultErrorText';
import { vaultError } from './vaultError';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

function usePathMessage() {
  const { t } = useI18n();
  return (why: PathProblem): string => {
    switch (why) {
      case 'reserved': return t('vault.pathReserved');
      case 'segments': return t('vault.pathSegments', { count: MAX_SEGMENTS });
      case 'length': return t('vault.pathLength');
      case 'segmentLength': return t('vault.pathSegmentLength');
      case 'emptySegment': return t('vault.pathEmptySegment');
      default: return t('vault.pathChars');
    }
  };
}

type PathValues = { path: string; description: string };

/** A new folder (the path starts at the chosen folder) or a folder's new path (its secrets and the references to them move with it). */
export function FolderPathDialog({ mode, from, onDone, onClose }: { mode: 'create' | 'rename'; from: string; onDone: (path: string, renamed?: SecretFolderRename) => void; onClose: () => void }) {
  const { t } = useI18n();
  const errorText = useVaultErrorText();
  const pathMessage = usePathMessage();
  const initial = useMemo<PathValues>(() => ({ path: mode === 'create' ? (from ? `${from}/` : '') : from, description: '' }), [mode, from]);
  const rules: FormRules<PathValues> = {
    path: [required<string, PathValues>(), ((v: string) => { const why = validateSecretPath(v.trim()); return why && why !== 'empty' ? pathMessage(why) : null; }) as Rule<string, PathValues>],
  };
  const form = useForm<PathValues>({ initial, rules });
  const labels = { path: mode === 'create' ? t('vaultAdmin.folderPath') : t('vaultAdmin.folderNewPath') };

  const save = async (values: PathValues) => {
    const path = values.path.trim();
    try {
      if (mode === 'create') {
        await putSecretFolder(consoleKitApi, path, values.description.trim() ? { description: values.description.trim() } : {});
        onDone(path);
      } else {
        onDone(path, await renameSecretFolder(consoleKitApi, from, path));
      }
      onClose();
    } catch (e) {
      form.setSubmitError(errorText(vaultError(e)));
    }
  };
  return (
    <FormDialog
      title={mode === 'create' ? t('vaultAdmin.newFolder') : t('vaultAdmin.renameFolderTitle', { path: from })}
      size="md" onClose={onClose} form={form} onSubmit={save} labels={labels}
      submitLabel={mode === 'create' ? t('vaultAdmin.create') : t('vaultAdmin.rename')} cancelLabel={t('secrets.cancel')} requireDirty={mode === 'rename'}
    >
      <FormField form={form} name="path" label={labels.path} hint={t('vault.folderHint')} required>
        {props => <input {...props} autoComplete="off" spellCheck={false} autoFocus className={`${INPUT_CLASS} font-mono`} />}
      </FormField>
      {mode === 'create'
        ? (
          <FormField form={form} name="description" label={t('vault.field_description')}>
            {props => <input {...props} autoComplete="off" className={INPUT_CLASS} />}
          </FormField>
        )
        : <p className="text-xs text-muted">{t('vaultAdmin.renameNote')}</p>}
    </FormDialog>
  );
}

type RulesValues = { description: string; inherit: boolean; rules: RuleRow[] };

function RulesForm({ path, record, inherited, onSaved, onOpenFolder, onClose }: { path: string; record: SecretFolderRecord; inherited: EffectiveRule[]; onSaved: () => void; onOpenFolder?: (path: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const errorText = useVaultErrorText();
  const initial = useMemo<RulesValues>(() => ({ description: record.description ?? '', inherit: record.inherit, rules: toRows(record.rules) }), [record]);
  const rules: FormRules<RulesValues> = {
    rules: ((rows: RuleRow[]) => (incomplete(rows) ? t('vaultAdmin.ruleIncomplete') : null)) as Rule<RuleRow[], RulesValues>,
  };
  const form = useForm<RulesValues>({ initial, rules });
  const rows = form.values.rules;

  const save = async (values: RulesValues) => {
    try {
      await putSecretFolder(consoleKitApi, path, { description: values.description.trim(), inherit: values.inherit, rules: fromRows(values.rules) });
      onSaved();
      onClose();
    } catch (e) {
      form.setSubmitError(errorText(vaultError(e)));
    }
  };
  return (
    <FormDialog title={t('vaultAdmin.rulesTitle', { path })} size="lg" onClose={onClose} form={form} onSubmit={save} submitLabel={t('secrets.save')} cancelLabel={t('secrets.cancel')} requireDirty>
      <p className="text-xs text-muted">{t('vaultAdmin.rulesIntro')}</p>
      <FormField form={form} name="description" label={t('vault.field_description')}>
        {props => <input {...props} autoComplete="off" className={INPUT_CLASS} />}
      </FormField>
      {form.values.inherit && <InheritedRules rules={inherited} onOpen={onOpenFolder} />}
      <div className="space-y-2">
        <h3 className="text-xs font-medium text-heading">{t('vaultAdmin.ownRules')}</h3>
        <RuleRowsEditor rows={rows} onChange={next => form.setValue('rules', next)} error={form.visibleError('rules') !== undefined ? String(form.visibleError('rules')) : undefined} />
      </div>
      <Switch className="text-xs" checked={form.values.inherit} onChange={on => form.setValue('inherit', on)} label={t('vaultAdmin.inherit')} />
      <AccessCheck folder={path} />
    </FormDialog>
  );
}

/** The ancestors of a path, nearest first: `a/b/c` is `a/b`, `a`. */
const ancestorsOf = (path: string): string[] => path.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, parts.length - i).join('/'));

/**
 * The rules a folder inherits: those of the records of the folders above it, nearest first, up to one that does not inherit. A folder
 * without a record has none (the server answers 404 for it).
 */
async function inheritedRules(path: string): Promise<EffectiveRule[]> {
  const out: EffectiveRule[] = [];
  for (const above of ancestorsOf(path)) {
    const record = await getSecretFolder(consoleKitApi, above).catch(() => undefined);
    if (!record) continue;
    out.push(...record.rules.map(rule => ({ ...rule, source: { kind: 'folder' as const, path: above } })));
    if (!record.inherit) break;
  }
  return out;
}

/** A folder's access rules: loads its record and the rules above it, then the editor. Admins only (the page decides who sees the button). */
export function FolderRulesDialog({ path, onSaved, onOpenFolder, onClose }: { path: string; onSaved: () => void; onOpenFolder?: (path: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const load = useCallback(async () => {
    const record = await getSecretFolder(consoleKitApi, path);
    return { record, inherited: await inheritedRules(path) };
  }, [path]);
  const loaded = useAsync(load, [load]);
  if (loaded.data) return <RulesForm path={path} record={loaded.data.record} inherited={loaded.data.inherited} onSaved={onSaved} onOpenFolder={onOpenFolder} onClose={onClose} />;
  return (
    <Modal open title={t('vaultAdmin.rulesTitle', { path })} size="lg" onClose={onClose} actions={<button type="button" className={BUTTON} onClick={onClose}>{t('secrets.cancel')}</button>}>
      {loaded.loading ? <div className="flex justify-center py-6"><Spinner /></div> : <ErrorState title={t('vaultAdmin.rulesFailed')} error={loaded.error} onRetry={loaded.refetch} />}
    </Modal>
  );
}
