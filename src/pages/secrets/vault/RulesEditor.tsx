import { ACCESS_ACTIONS, ACCESS_SUBJECT_KINDS, Badge, ChoiceSelect, Checkbox, Select } from '@qodalis/console-kit';
import type { AccessAction, AccessRule, AccessSubject, AccessSubjectKind, EffectiveRule } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useI18n } from '../../../i18n';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const SMALL = 'px-2 py-1 text-xs rounded-md bg-control hover:bg-control-hover text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50';

/** A rule as the editor holds it: the subject flattened, the actions in the order of {@link ACCESS_ACTIONS}. */
export interface RuleRow { kind: AccessSubjectKind; id: string; actions: AccessAction[] }

/** The choice provider that lists the subjects of a kind (a server that answers 404 `unknown_choice_provider` for one of them gets a plain text field). */
export const SUBJECT_PROVIDER: Record<AccessSubjectKind, string> = { user: 'users', group: 'groups', plugin: 'plugins', flow: 'flows', token: 'tokens' };

/** A rule's subject as a person reads it: the label when the server resolved one (the id then secondary, and in the tooltip), else the id. Never sent back. */
export function SubjectName({ subject, className = 'text-text' }: { subject: AccessSubject; className?: string }) {
  if (!subject.label || subject.label === subject.id) return <span className={`font-mono break-all ${className}`}>{subject.id}</span>;
  return (
    <span title={subject.id} className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <span className={`break-all ${className}`}>{subject.label}</span>
      <span className="font-mono text-[11px] text-muted break-all">{subject.id}</span>
    </span>
  );
}

export const toRows = (rules: readonly AccessRule[]): RuleRow[] => rules.map(rule => ({ kind: rule.subject.kind, id: rule.subject.id, actions: [...rule.actions] }));
export const fromRows = (rows: readonly RuleRow[]): AccessRule[] => rows.map(row => ({ subject: { kind: row.kind, id: row.id.trim() }, actions: row.actions }));
/** A rule needs a subject and at least one action. */
export const incomplete = (rows: readonly RuleRow[]): boolean => rows.some(row => row.id.trim() === '' || row.actions.length === 0);

/** The editable list of rules: kind, subject (picked from the server's list), the actions, remove, add. */
export function RuleRowsEditor({ rows, onChange, error, emptyText }: { rows: readonly RuleRow[]; onChange: (rows: RuleRow[]) => void; error?: string; emptyText?: string }) {
  const { t } = useI18n();
  const setRow = (index: number, patch: Partial<RuleRow>) => onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  const toggle = (index: number, action: AccessAction) => {
    const has = rows[index].actions.includes(action);
    setRow(index, { actions: ACCESS_ACTIONS.filter(a => (a === action ? !has : rows[index].actions.includes(a))) });
  };
  const kindOptions = ACCESS_SUBJECT_KINDS.map(kind => ({ value: kind, label: t(`vaultAdmin.kind_${kind}`) }));
  return (
    <div className="space-y-2">
      {rows.length === 0 && <p className="text-xs text-subtle">{emptyText ?? t('vaultAdmin.noOwnRules')}</p>}
      {rows.map((row, index) => (
        <div key={index} role="group" aria-label={t('vaultAdmin.ruleN', { n: index + 1 })} className="rounded-lg border border-border px-3 py-2 space-y-2">
          <div className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto] items-start">
            <Select<AccessSubjectKind> label={t('vaultAdmin.kindOfRule', { n: index + 1 })} options={kindOptions} value={row.kind} size="md" width="full"
              onChange={kind => setRow(index, { kind, id: '' })} />
            <ChoiceSelect key={row.kind} api={consoleKitApi} provider={SUBJECT_PROVIDER[row.kind]} label={t('vaultAdmin.subjectOfRule', { n: index + 1 })} value={row.id} onChange={id => setRow(index, { id })}
              textWhenUnknown clearable={false} />
            <button type="button" className={SMALL} aria-label={t('vaultAdmin.removeRule', { n: index + 1 })} onClick={() => onChange(rows.filter((_, at) => at !== index))}>{t('vaultAdmin.remove')}</button>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {ACCESS_ACTIONS.map(action => (
              <Checkbox key={action} className="text-xs items-center" checked={row.actions.includes(action)} onChange={() => toggle(index, action)} label={t(`vaultAdmin.action_${action}`)} />
            ))}
          </div>
        </div>
      ))}
      <button type="button" className={BUTTON} onClick={() => onChange([...rows, { kind: 'user', id: '', actions: [] }])}>{t('vaultAdmin.addRule')}</button>
      {error !== undefined && <p role="alert" className="text-xs text-error">{error}</p>}
    </div>
  );
}

const whereOf = (rule: EffectiveRule, root: string) => rule.origin.path || root;

/** Rules that come from the folders above, greyed: nothing here changes them. `onOpen` jumps to the rules of the folder they come from. */
export function InheritedRules({ rules, onOpen }: { rules: readonly EffectiveRule[]; onOpen?: (path: string) => void }) {
  const { t } = useI18n();
  if (rules.length === 0) return null;
  return (
    <div className="space-y-1">
      <h3 className="text-xs font-medium text-heading">{t('vaultAdmin.inheritedRules')}</h3>
      <ul aria-label={t('vaultAdmin.inheritedRules')} className="space-y-1.5">
        {rules.map((rule, index) => (
          <li key={index} className="rounded-lg border border-dashed border-border px-3 py-1.5 text-xs space-y-1">
            <div className="flex flex-wrap items-center gap-2 opacity-80">
              <span className="text-muted">{t(`vaultAdmin.kind_${rule.subject.kind}`)}</span>
              <SubjectName subject={rule.subject} />
              {rule.actions.map(action => <Badge key={action} variant="neutral">{t(`vaultAdmin.action_${action}`)}</Badge>)}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
              <span>{t('vaultAdmin.inheritedFrom', { path: whereOf(rule, t('vault.allSecrets')) })}</span>
              {onOpen && rule.origin.kind === 'folder' && (
                <button type="button" className={SMALL} aria-label={t('vaultAdmin.rulesOf', { path: whereOf(rule, t('vault.allSecrets')) })} onClick={() => onOpen(rule.origin.path)}>{t('vaultAdmin.openRules')}</button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
