import { useId, useState } from 'react';
import { ACCESS_ACTIONS, ACCESS_SUBJECT_KINDS, Badge, ChoiceSelect, INPUT_CLASS, Select, checkSecretAccess } from '@qodalis/console-kit';
import type { AccessAction, AccessDecision, AccessSubjectKind } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useI18n } from '../../../i18n';
import { SUBJECT_PROVIDER } from './RulesEditor';
import { validateSecretPath } from './secretName';
import { useVaultErrorText } from './useVaultErrorText';
import { vaultError } from './vaultError';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const REASONS = ['admin', 'no_person_rules', 'denied', 'rule', 'managed', 'owner', 'cut', 'baseline'] as const;
const reasonOf = (reason: string) => REASONS.find(known => known === reason);

/**
 * "May this subject do this with the secret?": asks the server (`GET /-/access/check`) and shows the answer with its reason and the
 * chain of rules it looked at. For a secret the name is fixed; for a folder the person names a secret in it (one that need not exist yet).
 * It judges the rules as saved, not the ones being edited.
 */
export function AccessCheck({ name, folder }: { name?: string; folder?: string }) {
  const { t } = useI18n();
  const errorText = useVaultErrorText();
  const nameId = useId();
  const [typed, setTyped] = useState(folder ? `${folder}/` : '');
  const [kind, setKind] = useState<AccessSubjectKind>('user');
  const [subject, setSubject] = useState('');
  const [action, setAction] = useState<AccessAction>('use');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<AccessDecision | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const secret = (name ?? typed).trim();
  const ready = subject.trim() !== '' && secret !== '' && validateSecretPath(secret) === null;
  const forget = () => { setAnswer(null); setProblem(null); };

  const run = async () => {
    setBusy(true);
    forget();
    try {
      setAnswer(await checkSecretAccess(consoleKitApi, { name: secret, subject: { kind, id: subject.trim() }, action }));
    } catch (e) {
      setProblem(errorText(vaultError(e)));
    } finally {
      setBusy(false);
    }
  };
  const known = answer ? reasonOf(answer.reason) : undefined;
  const reason = answer ? (known ? t(`vaultAdmin.reason_${known}`) : answer.reason) : '';
  return (
    <div role="group" aria-label={t('vaultAdmin.checkAccess')} className="rounded-lg border border-border px-3 py-2 space-y-2">
      <h3 className="text-xs font-medium text-heading">{t('vaultAdmin.checkAccess')}</h3>
      <p className="text-xs text-muted">{t('vaultAdmin.checkIntro')}</p>
      {!name && (
        <div className="space-y-1">
          <label htmlFor={nameId} className="block text-xs text-muted">{t('vaultAdmin.secretToCheck')}</label>
          <input id={nameId} className={`${INPUT_CLASS} font-mono`} value={typed} autoComplete="off" spellCheck={false} onChange={e => { setTyped(e.target.value); forget(); }} />
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-[9rem_minmax(0,1fr)_9rem]">
        <Select<AccessSubjectKind> label={t('vaultAdmin.kindToCheck')} options={ACCESS_SUBJECT_KINDS.map(k => ({ value: k, label: t(`vaultAdmin.kind_${k}`) }))} value={kind} size="md" width="full"
          onChange={value => { setKind(value); setSubject(''); forget(); }} />
        <ChoiceSelect key={kind} api={consoleKitApi} provider={SUBJECT_PROVIDER[kind]} label={t('vaultAdmin.subjectToCheck')} value={subject} onChange={value => { setSubject(value); forget(); }} textWhenUnknown clearable={false} />
        <Select<AccessAction> label={t('vaultAdmin.actionToCheck')} options={ACCESS_ACTIONS.map(a => ({ value: a, label: t(`vaultAdmin.action_${a}`) }))} value={action} size="md" width="full"
          onChange={value => { setAction(value); forget(); }} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={BUTTON} disabled={!ready || busy} onClick={() => void run()}>{t('vaultAdmin.check')}</button>
        {answer && (
          <div role="status" className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant={answer.allowed ? 'success' : 'error'}>{answer.allowed ? t('vaultAdmin.allowed') : t('vaultAdmin.notAllowed')}</Badge>
            <span className="text-text">{reason}</span>
          </div>
        )}
      </div>
      {answer && answer.effective.length > 0 && <p className="text-[11px] text-muted break-all">{t('vaultAdmin.checkedAgainst')} <span className="font-mono">{answer.effective.join(' › ')}</span></p>}
      {problem && <p role="alert" className="text-xs text-error break-words">{problem}</p>}
    </div>
  );
}
