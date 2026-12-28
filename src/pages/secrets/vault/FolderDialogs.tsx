import { useCallback, useMemo } from 'react';
import {
  ACCESS_ACTIONS, ACCESS_SUBJECT_KINDS, Badge, ChoiceSelect, ErrorState, FormDialog, FormField, INPUT_CLASS, Modal, Select, Spinner, createSecretFolder, getSecretFolder,
  renameSecretFolder, required, saveSecretFolder, useAsync, useForm,
} from '@qodalis/console-kit';
import type { AccessAction, AccessRule, AccessSubjectKind, EffectiveRule, FormRules, Rule } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useI18n } from '../../../i18n';
import { MAX_SEGMENTS, validateSecretPath, type PathProblem } from './secretName';
import { useVaultErrorText } from './useVaultErrorText';
import { vaultError } from './vaultError';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const SMALL = 'px-2 py-1 text-xs rounded-md bg-control hover:bg-control-hover text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50';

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
export function FolderPathDialog({ mode, from, onDone, onClose }: { mode: 'create' | 'rename'; from: string; onDone: (path: string) => void; onClose: () => void }) {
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
      if (mode === 'create') await createSecretFolder(consoleKitApi, { path, ...(values.description.trim() ? { description: values.description.trim() } : {}) });
      else await renameSecretFolder(consoleKitApi, from, path);
      onDone(path);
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

interface RuleRow { kind: AccessSubjectKind; id: string; actions: AccessAction[] }
type RulesValues = { description: string; inherit: boolean; rules: RuleRow[] };

/** The choice provider that lists the subjects of a kind. */
const PROVIDER: Record<AccessSubjectKind, string> = { user: 'users', group: 'groups', plugin: 'plugins', flow: 'flows', token: 'tokens' };
const toRows = (rules: readonly AccessRule[]): RuleRow[] => rules.map(rule => ({ kind: rule.subject.kind, id: rule.subject.id, actions: [...rule.actions] }));

/** Rules that come from the folders above, greyed: nothing here changes them. */
export function InheritedRules({ rules }: { rules: readonly EffectiveRule[] }) {
  const { t } = useI18n();
  if (rules.length === 0) return null;
  return (
    <div className="space-y-1">
      <h3 className="text-xs font-medium text-heading">{t('vaultAdmin.inheritedRules')}</h3>
      <ul aria-label={t('vaultAdmin.inheritedRules')} className="space-y-1.5 opacity-70">
        {rules.map((rule, index) => (
          <li key={index} className="rounded-lg border border-dashed border-border px-3 py-1.5 text-xs space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted">{t(`vaultAdmin.kind_${rule.subject.kind}`)}</span>
              <span className="font-mono text-text break-all">{rule.subject.id}</span>
              {rule.actions.map(action => <Badge key={action} variant="neutral">{t(`vaultAdmin.action_${action}`)}</Badge>)}
            </div>
            <p className="text-[11px] text-muted">{t('vaultAdmin.inheritedFrom', { path: rule.origin.path || t('vault.allSecrets') })}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RulesForm({ path, record, onSaved, onClose }: { path: string; record: { description?: string; rules: AccessRule[]; inherit: boolean; inherited?: EffectiveRule[] }; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const errorText = useVaultErrorText();
  const initial = useMemo<RulesValues>(() => ({ description: record.description ?? '', inherit: record.inherit, rules: toRows(record.rules) }), [record]);
  const rules: FormRules<RulesValues> = {
    rules: ((rows: RuleRow[]) => (rows.some(row => row.id.trim() === '' || row.actions.length === 0) ? t('vaultAdmin.ruleIncomplete') : null)) as Rule<RuleRow[], RulesValues>,
  };
  const form = useForm<RulesValues>({ initial, rules });
  const rows = form.values.rules;
  const setRow = (index: number, patch: Partial<RuleRow>) => form.setValue('rules', rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  const toggle = (index: number, action: AccessAction) => {
    const has = rows[index].actions.includes(action);
    setRow(index, { actions: ACCESS_ACTIONS.filter(a => (a === action ? !has : rows[index].actions.includes(a))) });
  };
  const kindOptions = ACCESS_SUBJECT_KINDS.map(kind => ({ value: kind, label: t(`vaultAdmin.kind_${kind}`) }));

  const save = async (values: RulesValues) => {
    try {
      await saveSecretFolder(consoleKitApi, path, {
        description: values.description.trim(),
        inherit: values.inherit,
        rules: values.rules.map(row => ({ subject: { kind: row.kind, id: row.id.trim() }, actions: row.actions })),
      });
      onSaved();
      onClose();
    } catch (e) {
      form.setSubmitError(errorText(vaultError(e)));
    }
  };
  return (
    <FormDialog title={t('vaultAdmin.rulesTitle', { path: path || t('vault.allSecrets') })} size="lg" onClose={onClose} form={form} onSubmit={save} submitLabel={t('secrets.save')} cancelLabel={t('secrets.cancel')} requireDirty>
      <p className="text-xs text-muted">{t('vaultAdmin.rulesIntro')}</p>
      <FormField form={form} name="description" label={t('vault.field_description')}>
        {props => <input {...props} autoComplete="off" className={INPUT_CLASS} />}
      </FormField>
      <InheritedRules rules={record.inherited ?? []} />
      <div className="space-y-2">
        <h3 className="text-xs font-medium text-heading">{t('vaultAdmin.ownRules')}</h3>
        {rows.length === 0 && <p className="text-xs text-subtle">{t('vaultAdmin.noOwnRules')}</p>}
        {rows.map((row, index) => (
          <div key={index} role="group" aria-label={t('vaultAdmin.ruleN', { n: index + 1 })} className="rounded-lg border border-border px-3 py-2 space-y-2">
            <div className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto] items-start">
              <Select<AccessSubjectKind> label={t('vaultAdmin.kindOfRule', { n: index + 1 })} options={kindOptions} value={row.kind} size="md" width="full"
                onChange={kind => setRow(index, { kind, id: '' })} />
              <ChoiceSelect key={row.kind} api={consoleKitApi} provider={PROVIDER[row.kind]} label={t('vaultAdmin.subjectOfRule', { n: index + 1 })} value={row.id} onChange={id => setRow(index, { id })}
                fallbackToText={row.kind === 'plugin' || row.kind === 'token'} clearable={false} />
              <button type="button" className={SMALL} aria-label={t('vaultAdmin.removeRule', { n: index + 1 })} onClick={() => form.setValue('rules', rows.filter((_, at) => at !== index))}>{t('vaultAdmin.remove')}</button>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {ACCESS_ACTIONS.map(action => (
                <label key={action} className="inline-flex items-center gap-1.5 text-xs text-text">
                  <input type="checkbox" className="accent-primary" checked={row.actions.includes(action)} onChange={() => toggle(index, action)} />
                  {t(`vaultAdmin.action_${action}`)}
                </label>
              ))}
            </div>
          </div>
        ))}
        <button type="button" className={BUTTON} onClick={() => form.setValue('rules', [...rows, { kind: 'user', id: '', actions: [] }])}>{t('vaultAdmin.addRule')}</button>
        {form.visibleError('rules') !== undefined && <p role="alert" className="text-xs text-error">{String(form.visibleError('rules'))}</p>}
      </div>
      <label className="flex items-start gap-2 text-xs text-text">
        <input type="checkbox" className="mt-0.5 accent-primary" checked={form.values.inherit} onChange={e => form.setValue('inherit', e.target.checked)} />
        <span>{t('vaultAdmin.inherit')}</span>
      </label>
    </FormDialog>
  );
}

/** A folder's access rules: loads the record, then the editor. Admins only (the page decides who sees the button). */
export function FolderRulesDialog({ path, onSaved, onClose }: { path: string; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const load = useCallback(() => getSecretFolder(consoleKitApi, path), [path]);
  const record = useAsync(load, [load]);
  if (record.data) return <RulesForm path={path} record={record.data} onSaved={onSaved} onClose={onClose} />;
  return (
    <Modal open title={t('vaultAdmin.rulesTitle', { path: path || t('vault.allSecrets') })} size="lg" onClose={onClose} actions={<button type="button" className={BUTTON} onClick={onClose}>{t('secrets.cancel')}</button>}>
      {record.loading ? <div className="flex justify-center py-6"><Spinner /></div> : <ErrorState title={t('vaultAdmin.rulesFailed')} error={record.error} onRetry={record.refetch} />}
    </Modal>
  );
}
