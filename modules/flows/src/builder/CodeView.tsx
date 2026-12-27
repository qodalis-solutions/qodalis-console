import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CodeEditor, ErrorState, SkeletonText, useApi } from '@qodalis/console-kit';
import { exportYaml } from '../api';
import { useFlowSchema } from '../catalog';
import { useI18n } from '../i18n';
import type { FlowDefinition } from '../types';
import { ensurePositions } from './autoLayout';
import { useYamlCheck, type CheckProblem } from './useYamlCheck';

export interface CodeDraft {
  definition: FlowDefinition;
  title: string;
  description: string;
}

export interface CodeStatus {
  /** The text differs from what the draft shows. */
  changed: boolean;
  /** Problems, or a check not done yet: the text cannot be applied or saved. */
  blocked: boolean;
}

export type Refusal = 'errors' | 'checking' | 'many' | 'empty' | 'name';

const lineOf = (text: string, key: string) => Math.max(1, text.split('\n').findIndex(l => new RegExp(`^${key}\\s*:`).test(l)) + 1);

/**
 * The Code side of the builder: the flow as YAML (from the server's writer) in the code editor, checked live. Going back
 * to Visual, Save and Publish go through `registerApply`'s function, which puts the checked definition in the draft as one
 * history entry, or refuses (and says why) while the text has problems, is being checked or holds more than one flow.
 */
export default function CodeView({ flow, draft, readOnly, onApply, onStatus, registerApply }: {
  flow: { id: string; name: string };
  draft: CodeDraft;
  readOnly: boolean;
  onApply: (next: CodeDraft) => void;
  onStatus: (status: CodeStatus) => void;
  registerApply: (apply: (() => boolean) | null) => void;
}) {
  const { t } = useI18n();
  const api = useApi();
  const schema = useFlowSchema(!readOnly);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [generated, setGenerated] = useState<string | null>(null);
  const [refused, setRefused] = useState<Refusal | null>(null);
  const [reveal, setReveal] = useState<{ line: number; column: number; key: number } | undefined>(undefined);
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  // The YAML of the draft as it is now, from the server's writer (once per time the view opens)
  useEffect(() => {
    let live = true;
    const d = draftRef.current;
    exportYaml(api, { name: flow.name, ...(d.title ? { title: d.title } : {}), ...(d.description ? { description: d.description } : {}), definition: d.definition }).then(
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
  }, [api, flow.name, attempt]);

  const body = text ?? '';
  const check = useYamlCheck(body, { enabled: text !== null && !readOnly, defaults: { name: flow.name, title: draft.title || undefined } });
  const parsed = check.result?.flows.length === 1 ? check.result.flows[0] : null;
  // A saved flow cannot be renamed by the text (the server's update takes no name)
  const renamed = parsed && parsed.name !== flow.name ? parsed.name : null;
  const problems = useMemo<CheckProblem[]>(() => {
    const list = [...check.errors];
    if (renamed !== null) list.push({ line: lineOf(body, 'name'), column: 1, code: 'name_changed', message: t('flows.code.refused.name', { name: renamed }) });
    if (check.failure) list.push({ line: 1, column: 1, code: 'check_failed', message: t('flows.code.checkFailed', { message: check.failure }) });
    return list;
  }, [check.errors, check.failure, renamed, body, t]);
  const many = !!check.result && check.result.errors.length === 0 && check.result.flows.length > 1;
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
    onApply({ definition: ensurePositions(parsed.definition), title: parsed.title ?? draftRef.current.title, description: parsed.description ?? '' });
    setGenerated(body);
    return true;
  }, [readOnly, changed, check.checking, empty, problems, renamed, many, parsed, body, onApply]);
  useEffect(() => {
    registerApply(apply);
    return () => registerApply(null);
  }, [apply, registerApply]);

  if (failed) return <ErrorState title={t('flows.code.loadFailed')} error={failed} onRetry={() => { setFailed(null); setAttempt(n => n + 1); }} />;
  if (text === null) return <SkeletonText lines={8} label={t('flows.loading')} />;

  const status = readOnly ? null : check.checking ? t('flows.code.checking') : many ? t('flows.code.refused.many') : problems.length > 0 ? t('flows.code.problems', { count: problems.length }) : t('flows.code.ok');
  return (
    <div className="flex flex-col gap-2 lg:flex-1 lg:min-h-0">
      <div className="h-[28rem] lg:h-auto lg:flex-1 lg:min-h-[12rem]">
      <CodeEditor
        language="yaml"
        label={t('flows.code.label')}
        value={text}
        onChange={setText}
        readOnly={readOnly}
        errors={readOnly ? [] : problems}
        schema={schema ?? undefined}
        undoableValue
        minHeight="10rem"
        fill
        revealLine={reveal}
      />
      </div>
      {!readOnly && (
        <div className="space-y-2 lg:max-h-[30%] lg:overflow-y-auto">
          <p role="status" className={`text-xs ${problems.length > 0 || many ? 'text-error' : 'text-muted'}`}>{status}</p>
          {refused && <p role="alert" className="text-xs text-error">{t(`flows.code.refused.${refused}`, { name: renamed ?? '' })}</p>}
          {problems.length > 0 && (
            <ul aria-label={t('flows.builder.problems')} className="rounded-xl border border-border bg-surface p-2 space-y-0.5">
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
