import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CodeEditor, ErrorState, SkeletonText } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { exportYaml } from './api';
import { definitionFromForm, formFromDefinition, type DefinitionForm } from './jobForm';
import { useYamlCheck, type CheckProblem } from './useYamlCheck';

export interface CodeStatus {
  /** The text differs from what the form shows. */
  changed: boolean;
  /** Problems, or a check not done yet: the text cannot be applied or saved. */
  blocked: boolean;
}

export type Refusal = 'errors' | 'checking' | 'many' | 'empty' | 'name';

const NEW_NAME = 'new-job';

/**
 * The Code side of the job editor: the job as YAML (from the server's writer) in the code editor, checked live
 * (`POST /definitions/yaml/check`). Going back to the form (and Save) goes through the function given to `registerApply`:
 * it puts the checked text in the form, or refuses (and says why) while the text has problems, is being checked, holds more
 * than one job or, for a saved job, gives it another name.
 */
export default function JobCodeView({ form, schema, savedName, readOnly, onApply, onStatus, registerApply }: {
  form: DefinitionForm;
  /** The JSON Schema of a job document, for completion (`GET /definitions/schema`). */
  schema: Record<string, unknown> | null;
  /** The name of the job being edited (it cannot be changed); undefined for a new one. */
  savedName?: string;
  readOnly: boolean;
  onApply: (next: DefinitionForm) => void;
  onStatus: (status: CodeStatus) => void;
  registerApply: (apply: (() => boolean) | null) => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState<string | null>(null);
  const [generated, setGenerated] = useState<string | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [refused, setRefused] = useState<Refusal | null>(null);
  const [reveal, setReveal] = useState<{ line: number; column: number; key: number } | undefined>(undefined);
  const formRef = useRef(form);
  useEffect(() => {
    formRef.current = form;
  }, [form]);

  // The YAML of the form as it is now, from the server's writer (once per time the view opens)
  useEffect(() => {
    let live = true;
    const definition = definitionFromForm(formRef.current);
    if (!definition.name) definition.name = NEW_NAME;
    exportYaml({ definition }).then(
      res => {
        if (!live) return;
        setGenerated(res.yaml);
        setText(res.yaml);
      },
      err => live && setFailed(err),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const body = text ?? '';
  const check = useYamlCheck(body, { enabled: text !== null && !readOnly, name: savedName });
  const parsed = check.result && check.result.errors.length === 0 && check.result.definitions.length === 1 ? check.result.definitions[0].definition : null;
  const renamed = savedName !== undefined && parsed && parsed.name !== savedName ? parsed.name : null;
  const problems = useMemo<CheckProblem[]>(() => {
    const list = [...check.errors];
    if (renamed !== null) list.push({ line: Math.max(1, body.split('\n').findIndex(l => /^name\s*:/.test(l)) + 1), column: 1, code: 'name_changed', message: t('definitions.code.refused.name', { name: renamed }) });
    if (check.failure) list.push({ line: 1, column: 1, code: 'check_failed', message: t('definitions.code.checkFailed', { message: check.failure }) });
    return list;
  }, [check.errors, check.failure, renamed, body, t]);
  const many = !!check.result && check.result.errors.length === 0 && check.result.definitions.length > 1;
  const empty = text !== null && body.trim() === '';
  const changed = text !== null && text !== generated;
  const blocked = !readOnly && (problems.length > 0 || check.checking || many || empty);

  useEffect(() => onStatus({ changed, blocked }), [changed, blocked, onStatus]);

  const apply = useCallback((): boolean => {
    if (readOnly || !changed) return true;
    const refuse = (reason: Refusal) => {
      setRefused(reason);
      return false;
    };
    if (check.checking) return refuse('checking');
    if (empty) return refuse('empty');
    if (problems.length > 0) return refuse(renamed !== null && problems.length === 1 ? 'name' : 'errors');
    if (many) return refuse('many');
    if (!parsed) return refuse('checking');
    setRefused(null);
    onApply(formFromDefinition(savedName !== undefined ? { ...parsed, name: savedName } : parsed));
    setGenerated(body);
    return true;
  }, [readOnly, changed, check.checking, empty, problems, renamed, many, parsed, body, savedName, onApply]);
  useEffect(() => {
    registerApply(apply);
    return () => registerApply(null);
  }, [apply, registerApply]);

  if (failed) return <ErrorState title={t('definitions.code.loadFailed')} error={failed} onRetry={() => { setFailed(null); setAttempt(n => n + 1); }} />;
  if (text === null) return <SkeletonText lines={8} label={t('definitions.loading')} />;

  const status = readOnly ? null : check.checking ? t('definitions.code.checking') : many ? t('definitions.code.refused.many') : problems.length > 0 ? t('definitions.code.problems', { count: problems.length }) : t('definitions.code.ok');
  return (
    <div className="space-y-2">
      <CodeEditor
        language="yaml"
        label={t('definitions.code.label')}
        value={text}
        onChange={setText}
        readOnly={readOnly}
        errors={readOnly ? [] : problems}
        schema={schema ?? undefined}
        undoableValue
        minHeight="24rem"
        revealLine={reveal}
      />
      {!readOnly && (
        <div className="space-y-2">
          <p role="status" className={`text-xs ${problems.length > 0 || many ? 'text-error' : 'text-muted'}`}>{status}</p>
          {refused && <p role="alert" className="text-xs text-error">{t(`definitions.code.refused.${refused}`, { name: renamed ?? '' })}</p>}
          {problems.length > 0 && (
            <ul aria-label={t('definitions.code.problemsList')} className="rounded-xl border border-border bg-surface p-2 space-y-0.5">
              {problems.map((p, i) => (
                <li key={i}>
                  <button type="button" onClick={() => setReveal(r => ({ line: p.line, column: p.column, key: (r?.key ?? 0) + 1 }))} className="w-full text-left text-xs rounded px-2 py-1 hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
                    <span className="font-mono text-muted">{p.line}:{p.column}</span> <span className="text-text">{p.message}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
