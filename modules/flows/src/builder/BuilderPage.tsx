import { Suspense, lazy, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ErrorState, FormDialog, FormField, NoAccessState, SkeletonText, pattern, required, useApi, useAsync, useConfirm, useConsole, useForm, useQueryParams, isEmbedded, postToHost,
} from '@qodalis/console-kit';
import { NAME_PATTERN, createFlow, errorCode, errorMessage, exportYaml, getFlow, publishFlow, updateFlow, validateFlow } from '../api';
import { useStepCatalog } from '../catalog';
import { prefillFromQuery } from '../embedPrefill';
import type { Abilities } from '../flowsView';
import { useI18n, type Translate } from '../i18n';
import DuplicateDialog from '../DuplicateDialog';
import RunDialog from '../RunDialog';
import CodeView, { type CodeDraft, type CodeStatus } from './CodeView';
import type { FlowDefinition, FlowDetail, FlowIssue, FlowNode, FlowPosition } from '../types';
import { BUTTON, INPUT, PRIMARY_BUTTON, downloadText } from '../ui';
import { NODE_HEIGHT, ensurePositions, tidy } from './autoLayout';
import {
  addNode, changeTrigger, connect, disconnect, edgeFrom, emptyDefinition, moveNode, portsOf, removeNode, triggerOf,
} from './definition';
import { createHistory } from './history';
import { invalidLimits, invalidNodes, issuesByNode, localIssues, mergeIssues, unavailableNodes, type BuilderIssue } from './issues';
import Palette from './Palette';
import SettingsPanel from './SettingsPanel';
import { DebugBar, DebugPanel, useBreakpoints, useDebugSession, type Mocks } from './debug';
import { statusByNode, takenEdges } from '../runView';

// React Flow is loaded when a builder opens, not with the list page
const Canvas = lazy(() => import('./Canvas'));

interface Draft {
  definition: FlowDefinition;
  title: string;
  description: string;
}

const draftOf = (flow: FlowDetail): Draft => ({ definition: ensurePositions(flow.definition ?? emptyDefinition()), title: flow.title ?? '', description: flow.description ?? '' });
const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

/** The words of an issue: the server's own text, or the page's for the checks it makes itself. */
export function issueText(issue: BuilderIssue, t: Translate): string {
  if (!issue.local && issue.message) return issue.message;
  switch (issue.code) {
    case 'missing_field': return t('flows.builder.issue.missing_field', { field: issue.field ?? '' });
    case 'invalid_field': return t('flows.builder.issue.invalid_field', { field: issue.field ?? '' });
    case 'unknown_type': return t('flows.builder.issue.unknown_type');
    case 'invalid_id': return t('flows.builder.issue.invalid_id');
    default: return issue.message || issue.code;
  }
}

/** Asks the name (and title) of a new flow, creates it, and opens it. */
function NewFlowDialog({ go }: { go: (to: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const embedded = isEmbedded();
  // opened by another page (the site builder): a first trigger it asked for, checked as if typed by hand
  const [query] = useQueryParams();
  const prefill = useMemo(() => (embedded ? prefillFromQuery(query) : null), [embedded, query]);
  const form = useForm({ initial: { name: '', title: prefill?.title ?? '' }, rules: { name: [required(), pattern(NAME_PATTERN, t('flows.duplicate.nameInvalid'))] } });
  return (
    <FormDialog
      title={t('flows.builder.new.title')}
      form={form}
      onClose={() => (embedded ? postToHost({ type: 'qd:flow-closed' }) : go('/'))}
      submitLabel={t('flows.builder.new.create')}
      cancelLabel={t('flows.cancel')}
      labels={{ name: t('flows.builder.new.name') }}
      onSubmit={async values => {
        try {
          const created = await createFlow(api, { name: values.name, ...(values.title.trim() ? { title: values.title.trim() } : {}), ...(prefill ? { definition: prefill.definition } : {}) });
          postToHost({ type: 'qd:flow-saved', id: created?.id ?? values.name, name: values.name });
          go(`/${encodeURIComponent(created?.id ?? values.name)}/edit`);
        } catch (err) {
          if (errorCode(err) === 'name_taken') {
            form.setServerError('name', t('flows.duplicate.nameTaken', { name: values.name }));
            return;
          }
          throw err;
        }
      }}
    >
      <FormField form={form} name="name" label={t('flows.builder.new.name')} hint={t('flows.duplicate.nameHint')} required>
        {p => <input {...p} autoFocus autoComplete="off" spellCheck={false} className={`${INPUT} font-mono`} />}
      </FormField>
      <FormField form={form} name="title" label={t('flows.duplicate.titleLabel')}>
        {p => <input {...p} autoComplete="off" className={INPUT} />}
      </FormField>
    </FormDialog>
  );
}

/** Publishing asks for an optional note; the server's refusals are shown as sentences. */
function PublishDialog({ flowId, onClose, onPublished, onInvalid }: { flowId: string; onClose: () => void; onPublished: (version: number | undefined) => void; onInvalid: (issues: FlowIssue[]) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const form = useForm({ initial: { note: '' } });
  return (
    <FormDialog
      title={t('flows.builder.publish.title')}
      form={form}
      onClose={onClose}
      submitLabel={t('flows.builder.publish')}
      cancelLabel={t('flows.cancel')}
      onSubmit={async values => {
        try {
          const res = await publishFlow(api, flowId, values.note.trim() || undefined);
          onPublished(res?.version);
        } catch (err) {
          const code = errorCode(err);
          if (code === 'invalid_definition') {
            onInvalid(((err as { body?: { issues?: FlowIssue[] } }).body?.issues ?? []) as FlowIssue[]);
          } else if (code === 'permission_escalation') {
            form.setSubmitError(t('flows.builder.publish.escalation', { detail: errorMessage(err) }));
          } else if (code === 'nothing_to_publish') {
            form.setSubmitError(t('flows.builder.publish.nothing'));
          } else {
            form.setSubmitError(errorMessage(err));
          }
        }
      }}
    >
      <FormField form={form} name="note" label={t('flows.builder.publish.note')} hint={t('flows.builder.publish.noteHint')}>
        {p => <textarea {...p} rows={3} className={INPUT} />}
      </FormField>
    </FormDialog>
  );
}

function Notice({ tone = 'info', children, action }: { tone?: 'info' | 'warning' | 'error'; children: React.ReactNode; action?: React.ReactNode }) {
  const color = tone === 'error' ? 'border-error/40 bg-error/10 text-error' : tone === 'warning' ? 'border-warning/40 bg-warning/10 text-warning' : 'border-info/40 bg-info/10 text-info';
  return (
    <div role={tone === 'info' ? 'status' : 'alert'} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${color}`}>
      <div className="min-w-0 break-words">{children}</div>
      {action && <div className="flex gap-2">{action}</div>}
    </div>
  );
}

const NO_ISSUES: FlowIssue[] = [];

function Editor({ flow, steps, can, go, onReload }: { flow: FlowDetail; steps: import('../types').StepCatalogEntry[]; can: Abilities; go: (to: string) => void; onReload: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const [params, setParams] = useQueryParams();
  // While a debug run of the draft is open the builder only shows it (spec 23.5)
  const [debugRunId, setDebugRunId] = useState<string | null>(null);
  const [startingDebug, setStartingDebug] = useState(false);
  const [mocks, setMocks] = useState<Mocks>({});
  const [breakpoints, toggleBreakpoint] = useBreakpoints(flow.id);
  const debugging = debugRunId !== null;
  const readOnly = !can.edit || flow.origin === 'code' || debugging;
  const initial = useMemo(() => draftOf(flow), [flow]);
  const [history] = useState(() => createHistory<Draft>(initial));
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [base, setBase] = useState<Draft>(initial);
  const [revision, setRevision] = useState(flow.draftRevision);
  // The server's flag: the saved draft differs from the published version (a title or description alone is not versioned)
  const [draftChanged, setDraftChanged] = useState(flow.hasDraftChanges !== false);
  const draftChangedRef = useRef(draftChanged);
  // What the server said about one definition: it is shown only while the draft is still that definition (an edit makes it stale)
  const [serverAnswer, setServerAnswer] = useState<{ list: FlowIssue[]; definition: FlowDefinition }>({ list: flow.issues ?? [], definition: initial.definition });
  const setServerIssues = (list: FlowIssue[], definition: FlowDefinition = history.present.definition) => setServerAnswer({ list, definition });
  const [problemsOpen, setProblemsOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; tick: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);
  const [conflict, setConflict] = useState<{ revision?: number } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [runningDraft, setRunningDraft] = useState(false);
  const [duplicating, setDuplicating] = useState(false);

  const draft = history.present;
  const catalog = steps;
  const layoutPorts = { ports: (n: FlowNode) => portsOf(n, steps) };
  // A read-only flow can still be laid out for viewing: nothing of it is saved
  const [viewTidied, setViewTidied] = useState(false);
  const tidied = useMemo(() => (readOnly && viewTidied ? tidy(draft.definition, layoutPorts) : null), [readOnly, viewTidied, draft.definition, steps]); // eslint-disable-line react-hooks/exhaustive-deps
  const def = tidied ?? draft.definition;
  const [codeStatus, setCodeStatus] = useState<CodeStatus>({ changed: false, blocked: false });
  const applyCode = useRef<(() => boolean) | null>(null);
  const registerApply = useCallback((fn: (() => boolean) | null) => { applyCode.current = fn; }, []);
  const draftDirty = useMemo(() => !same(draft, base), [draft, base]);
  const savedIds = useMemo(() => new Set(base.definition.nodes.map(n => n.id)), [base]);
  const view = params.get('view') === 'code' ? 'code' : 'visual';
  const dirty = draftDirty || (view === 'code' && codeStatus.changed);

  // Every change goes through the history, from the latest state (a delete may arrive as several calls at once)
  const update = useCallback((fn: (d: Draft) => Draft, key?: string) => {
    const next = fn(history.present);
    if (next === history.present) return;
    history.push(next, key);
    bump();
  }, [history]);
  const onDef = useCallback((next: FlowDefinition, key?: string) => update(d => (next === d.definition ? d : { ...d, definition: next }), key), [update]);
  const edit = useCallback((fn: (d: FlowDefinition) => FlowDefinition, key?: string) => update(d => { const next = fn(d.definition); return next === d.definition ? d : { ...d, definition: next }; }, key), [update]);
  const onMeta = useCallback((patch: { title?: string; description?: string }, key: string) => update(d => ({ ...d, ...patch }), `meta:${key}`), [update]);

  const current = selected && def.nodes.some(n => n.id === selected) ? selected : null;
  const local = useMemo(() => localIssues(def, catalog), [def, catalog]);
  const serverIssues = serverAnswer.definition === def ? serverAnswer.list : NO_ISSUES;
  const issues = useMemo(() => mergeIssues(local, serverIssues), [local, serverIssues]);
  const byNode = useMemo(() => issuesByNode(issues), [issues]);
  const invalid = useMemo(() => invalidNodes(def, catalog), [def, catalog]);
  const limitsBad = useMemo(() => invalidLimits(def), [def]);
  const unavailable = useMemo(() => unavailableNodes(def, catalog), [def, catalog]);
  const nameOf = (id: string) => def.nodes.find(n => n.id === id)?.name || id;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const embedded = isEmbedded();
  /** In a frame of another page "Done" asks that page to close the dialog (after the same question about unsaved changes). */
  const done = async () => {
    if (dirty) {
      const ok = await confirm({ title: t('flows.builder.leave.title'), message: t('flows.builder.leave.message'), confirmLabel: t('flows.builder.leave.confirm'), cancelLabel: t('flows.builder.leave.stay'), tone: 'danger' });
      if (!ok) return;
    }
    postToHost({ type: 'qd:flow-closed', id: flow.id, name: flow.name });
  };
  const leave = async (to: string) => {
    if (dirty) {
      const ok = await confirm({ title: t('flows.builder.leave.title'), message: t('flows.builder.leave.message'), confirmLabel: t('flows.builder.leave.confirm'), cancelLabel: t('flows.builder.leave.stay'), tone: 'danger' });
      if (!ok) return;
    }
    go(to);
  };

  // --- Editing
  const select = (id: string | null) => {
    setSelected(id);
    if (id) setFocus(f => ({ id, tick: (f?.tick ?? 0) + 1 }));
  };
  const addFromPalette = (type: string, at?: FlowPosition) => {
    if (at) {
      const dropped = addNode(def, type, at, catalog);
      if (dropped === def) return;
      onDef(dropped);
      select(dropped.nodes[dropped.nodes.length - 1].id);
      return;
    }
    const parent = current ? def.nodes.find(n => n.id === current) : undefined;
    const lowest = Math.max(-(NODE_HEIGHT + 80), ...def.nodes.map(n => n.position?.y ?? 0));
    const position: FlowPosition = parent?.position ? { x: parent.position.x, y: parent.position.y + NODE_HEIGHT + 80 } : { x: def.nodes[def.nodes.length - 1]?.position?.x ?? 0, y: lowest + NODE_HEIGHT + 80 };
    let next = addNode(def, type, position, catalog);
    if (next === def) return;
    const added = next.nodes[next.nodes.length - 1];
    if (parent) {
      const free = portsOf(parent, catalog).find(p => p !== 'error' && !edgeFrom(def, parent.id, p));
      if (free) next = connect(next, parent.id, free, added.id, catalog);
    }
    onDef(next);
    select(added.id);
  };
  const onApplyCode = useCallback((next: CodeDraft) => update(d => (same(d, next) ? d : next)), [update]);
  const setView = (v: 'visual' | 'code') => setParams(prev => { const n = new URLSearchParams(prev); if (v === 'code') n.set('view', 'code'); else n.delete('view'); return n; });
  // Going back to Visual applies the text as one history entry, or stays where it is while the text cannot be applied
  const switchView = (v: 'visual' | 'code') => {
    if (v === view) return;
    if (v === 'visual' && applyCode.current && !applyCode.current()) return;
    if (v === 'visual') setCodeStatus({ changed: false, blocked: false });
    setView(v);
  };
  const exportDraft = async () => {
    if (view === 'code' && applyCode.current && !applyCode.current()) return;
    const d = history.present;
    try {
      const { yaml } = await exportYaml(api, { name: flow.name, ...(d.title ? { title: d.title } : {}), ...(d.description ? { description: d.description } : {}), definition: d.definition });
      downloadText(`${flow.name}.flow.yaml`, yaml);
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };
  const undo = () => { if (history.undo()) bump(); };
  const redo = () => { if (history.redo()) bump(); };

  // --- Save, validate, publish
  const applySaved = (fresh: FlowDetail, sent: Draft) => {
    const saved = draftOf(fresh);
    setBase(saved);
    setRevision(fresh.draftRevision);
    draftChangedRef.current = fresh.hasDraftChanges !== false;
    setDraftChanged(draftChangedRef.current);
    setConflict(null);
    if (same(history.present, sent)) {
      history.reset(saved);
      bump();
      setServerIssues(fresh.issues ?? [], saved.definition);
    }
  };
  const save = async (expected?: number): Promise<boolean> => {
    // From the Code view the text goes into the draft first (refused while it has problems)
    if (view === 'code' && applyCode.current && !applyCode.current()) return false;
    const sent = history.present;
    setSaving(true);
    try {
      let fresh = await updateFlow(api, flow.id, { title: sent.title, description: sent.description, definition: sent.definition, expectedRevision: expected ?? revision });
      if (!fresh || !fresh.definition || typeof fresh.draftRevision !== 'number') fresh = await getFlow(api, flow.id);
      applySaved(fresh, sent);
      notify(t('flows.builder.saved'), 'success');
      postToHost({ type: 'qd:flow-saved', id: flow.id, name: flow.name });
      return true;
    } catch (err) {
      const code = errorCode(err);
      if (code === 'conflict') setConflict({ revision: (err as { body?: { draftRevision?: number } }).body?.draftRevision });
      else notify(code === 'code_flow' ? t('flows.builder.codeFlowRefused') : errorMessage(err), 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };
  const overwrite = async () => {
    let rev = conflict?.revision;
    if (rev === undefined) {
      try {
        rev = (await getFlow(api, flow.id)).draftRevision;
      } catch (err) {
        notify(errorMessage(err), 'error');
        return;
      }
    }
    await save(rev);
  };
  const validate = async () => {
    setValidating(true);
    try {
      const validated = history.present.definition;
      const res = await validateFlow(api, flow.id, validated);
      setServerIssues(res?.issues ?? [], validated);
      setProblemsOpen(true);
      notify(res?.valid ? t('flows.builder.validate.ok') : t('flows.builder.validate.problems', { count: (res?.issues ?? []).filter(i => i.severity === 'error').length }), res?.valid ? 'success' : 'error');
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setValidating(false);
    }
  };
  const startPublish = async () => {
    if (dirty && !(await save())) return;
    // Saving may have left the draft equal to the published version (only the title changed)
    if (!draftChangedRef.current) { notify(t('flows.builder.publish.nothing'), 'info'); return; }
    setPublishing(true);
  };

  // The server runs the saved draft, so unsaved changes are saved first
  const startRunDraft = async () => {
    if (dirty && !(await save())) return;
    setRunningDraft(true);
  };

  const startDebug = async () => {
    if (flow.origin !== 'code' && dirty && !(await save())) return;
    setStartingDebug(true);
  };
  const session = useDebugSession(debugRunId);
  const debugStatus = useMemo(() => (debugging ? statusByNode(session.rows) : undefined), [debugging, session.rows]);
  const debugTaken = useMemo(() => (debugging ? takenEdges(def, session.rows) : undefined), [debugging, def, session.rows]);
  const pausedAt = session.run?.waitingFor?.kind === 'debugger' ? session.run.waitingFor.nodeId : undefined;
  const debugProps = useMemo(() => (debugging ? {
    breakpoints, pausedAt, toggle: toggleBreakpoint,
    label: (id: string, set: boolean) => t(set ? 'flows.debug.breakpoint.clear' : 'flows.debug.breakpoint.set', { node: def.nodes.find(n => n.id === id)?.name || id }),
  } : undefined), [debugging, breakpoints, pausedAt, toggleBreakpoint, t, def.nodes]);
  const closeDebug = () => { setDebugRunId(null); setMocks({}); };

  // --- What may be done now
  const codeBlocked = view === 'code' && codeStatus.blocked;
  const saveOff = readOnly || !dirty || saving || invalid.length > 0 || limitsBad || codeBlocked;
  const saveTitle = invalid.length > 0 ? t('flows.builder.save.invalid', { nodes: invalid.map(n => nameOf(n.id)).join(', ') }) : limitsBad ? t('flows.builder.save.limits') : undefined;
  const nothingToPublish = !dirty && !draftChanged;
  const publishOff = readOnly || !can.publish || saving || codeBlocked || unavailable.length > 0 || invalid.length > 0 || limitsBad || nothingToPublish;
  const publishTitle = nothingToPublish ? t('flows.builder.publish.nothing') : unavailable.length > 0 ? t('flows.builder.publish.unavailable', { nodes: unavailable.map(n => nameOf(n.id)).join(', ') }) : invalid.length > 0 ? t('flows.builder.save.invalid', { nodes: invalid.map(n => nameOf(n.id)).join(', ') }) : limitsBad ? t('flows.builder.save.limits') : undefined;

  const canvasTexts = useMemo(() => ({
    unavailable: t('flows.builder.node.unavailable'),
    issues: (count: number) => t('flows.builder.node.issues', { count }),
    target: t('flows.builder.node.input'),
    label: t('flows.builder.canvas'),
    status: (status: string) => t(`flows.step.status.${status}` as Parameters<typeof t>[0]),
    minimap: t('flows.builder.minimap'),
  }), [t]);

  const onKey = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (readOnly || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
    if (el.closest('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  };

  const trigger = triggerOf(def, catalog);
  const errorCount = issues.filter(i => i.severity === 'error').length;

  return (
    // framed in a dialog of another page: the frame's whole height, one padding (the dialog has its own frame), no room kept for the CLI bar
    <div className={`flex flex-col gap-3 ${embedded ? 'h-dvh min-h-full p-3' : 'p-4 sm:p-6 lg:h-dvh lg:pb-14'}`} onKeyDown={onKey}>
      <div className="flex flex-wrap items-center gap-2">
        {embedded ? (
          <button type="button" className={PRIMARY_BUTTON} onClick={() => void done()}>{t('flows.embed.done')}</button>
        ) : (
          <button type="button" className={BUTTON} onClick={() => void leave('/')}>{t('flows.back')}</button>
        )}
        <h3 className="min-w-0 truncate text-sm font-medium text-heading">
          <span className="font-mono">{flow.name}</span>
          {draft.title && <span className="ml-2 text-muted font-normal">{draft.title}</span>}
          {dirty && <span className="ml-2 text-xs text-warning font-normal">{t('flows.builder.unsaved')}</span>}
        </h3>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t('flows.builder.view')} className="inline-flex rounded-lg border border-border overflow-hidden">
            {(['visual', 'code'] as const).map(v => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => switchView(v)}
                className={`px-3 py-1.5 text-xs ${view === v ? 'bg-primary text-on-primary' : 'bg-control text-text hover:bg-control-hover'}`}>{t(`flows.builder.view.${v}`)}</button>
            ))}
          </div>
          <button type="button" className={BUTTON} disabled={readOnly || view === 'code' || !history.canUndo()} onClick={undo}>{t('flows.builder.undo')}</button>
          <button type="button" className={BUTTON} disabled={readOnly || view === 'code' || !history.canRedo()} onClick={redo}>{t('flows.builder.redo')}</button>
          <button type="button" className={BUTTON} disabled={view === 'code'} onClick={() => (readOnly ? setViewTidied(true) : edit(d => tidy(d, layoutPorts)))}>{t('flows.builder.tidy')}</button>
          <button type="button" className={BUTTON} onClick={() => void exportDraft()}>{t('flows.builder.export')}</button>
          <button type="button" className={BUTTON} disabled={validating} onClick={() => void validate()}>{t('flows.builder.validate')}</button>
          <button type="button" className={BUTTON} disabled={saveOff} title={saveTitle} onClick={() => void save()}>{saving ? t('flows.builder.saving') : t('flows.builder.save')}</button>
          {can.run && can.edit && !readOnly && <button type="button" className={BUTTON} disabled={saving || codeBlocked || invalid.length > 0 || limitsBad} onClick={() => void startRunDraft()}>{t('flows.builder.runDraft')}</button>}
          {can.run && can.edit && !debugging && <button type="button" className={BUTTON} disabled={saving || codeBlocked || invalid.length > 0 || limitsBad} onClick={() => void startDebug()}>{t('flows.builder.debug')}</button>}
          {can.publish && <button type="button" className={PRIMARY_BUTTON} disabled={publishOff} title={publishTitle} onClick={() => void startPublish()}>{t('flows.builder.publish')}</button>}
        </div>
      </div>

      {flow.origin === 'code' && (
        <Notice action={can.edit ? <button type="button" className={BUTTON} onClick={() => setDuplicating(true)}>{t('flows.action.duplicate')}</button> : undefined}>
          {t('flows.builder.codeFlow', { source: flow.originTitle ?? flow.originSource ?? t('flows.origin.code'), detail: flow.originDetail ?? '' })}
        </Notice>
      )}
      {debugging && <Notice>{t('flows.debug.readOnly')}</Notice>}
      {debugging && debugRunId && <DebugBar flowId={flow.id} published={flow.origin === 'code'} session={session} runId={debugRunId} breakpoints={breakpoints} mocks={mocks} nameOf={nameOf} onRestarted={setDebugRunId} onClose={closeDebug} />}
      {flow.origin !== 'code' && !can.edit && <Notice>{t('flows.builder.readOnly')}</Notice>}
      {conflict && (
        <Notice tone="warning" action={<><button type="button" className={BUTTON} onClick={onReload}>{t('flows.builder.conflict.reload')}</button><button type="button" className={BUTTON} disabled={saving} onClick={() => void overwrite()}>{t('flows.builder.conflict.overwrite')}</button></>}>
          {t('flows.builder.conflict')}
        </Notice>
      )}

      {problemsOpen && issues.length > 0 && (
        <section aria-label={t('flows.builder.problems')} className="rounded-xl border border-border bg-surface p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-heading">{t('flows.builder.problems.count', { count: issues.length })}</h3>
            <button type="button" className={BUTTON} onClick={() => setProblemsOpen(false)}>{t('flows.builder.problems.close')}</button>
          </div>
          <ul className="space-y-1">
            {issues.map((issue, i) => (
              <li key={i}>
                <button type="button" onClick={() => { if (issue.nodeId) select(issue.nodeId); }} className="w-full text-left text-xs rounded px-2 py-1 hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
                  <span className={issue.severity === 'error' ? 'text-error' : 'text-warning'}>{issue.severity === 'error' ? '●' : '▲'}</span>{' '}
                  {issue.nodeId && <span className="font-mono text-muted">{nameOf(issue.nodeId)}: </span>}
                  <span className="text-text">{issueText(issue, t)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!problemsOpen && errorCount > 0 && issues.some(i => !i.local) && (
        <button type="button" className="text-xs text-error underline" onClick={() => setProblemsOpen(true)}>{t('flows.builder.problems.show', { count: errorCount })}</button>
      )}

      {view === 'code' ? (
        <CodeView flow={flow} draft={draft} readOnly={readOnly} onApply={onApplyCode} onStatus={setCodeStatus} registerApply={registerApply} />
      ) : (
        <div className={`grid gap-3 lg:flex-1 lg:min-h-0 ${readOnly ? 'lg:grid-cols-[minmax(0,1fr)_22rem]' : 'lg:grid-cols-[13rem_minmax(0,1fr)_22rem]'} lg:grid-rows-[minmax(0,1fr)]`}>
          {!readOnly && (
            <Palette catalog={steps} triggerType={trigger?.type} readOnly={readOnly} onAdd={addFromPalette} onChangeTrigger={type => edit(d => changeTrigger(d, type, catalog))} onNewAction={can.edit ? () => void leave('/actions/new') : undefined} />
          )}
          <div className="min-w-0 order-1 lg:order-none lg:min-h-0">
            <Suspense fallback={<SkeletonText lines={6} label={t('flows.loading')} />}>
              <Canvas
                definition={def}
                catalog={catalog}
                selectedId={current}
                issues={byNode}
                readOnly={readOnly}
                focus={focus}
                texts={canvasTexts}
                nodeStatus={debugStatus}
                takenEdges={debugTaken}
                debug={debugProps}
                className="h-[28rem] lg:h-full min-h-[20rem]"
                onSelect={setSelected}
                onDropStep={addFromPalette}
                onMove={(id, position) => edit(d => moveNode(d, id, position), `move:${id}`)}
                onConnect={(from, port, to) => edit(d => connect(d, from, port, to, catalog))}
                // Deleting a node makes React Flow report its edges too: the key keeps both in one undo step
                onDeleteNodes={ids => { edit(d => ids.reduce((acc, id) => removeNode(acc, id, catalog), d), 'delete'); setSelected(null); }}
                onDeleteEdges={ids => edit(d => { const live = ids.filter(id => d.edges.some(e => e.id === id)); return live.length === 0 ? d : live.reduce(disconnect, d); }, 'delete')}
              />
            </Suspense>
          </div>
          {debugging ? (
            <DebugPanel
              node={def.nodes.find(n => n.id === current) ?? null}
              session={session}
              catalog={catalog}
              mock={current ? mocks[current] : undefined}
              onMock={(id, mock) => setMocks(m => ({ ...m, [id]: mock }))}
              onUnmock={id => setMocks(m => { const { [id]: _gone, ...rest } = m; void _gone; return rest; })}
            />
          ) : (
          <SettingsPanel
            flowId={flow.id}
            def={def}
            selectedId={current}
            catalog={catalog}
            steps={steps}
            savedIds={savedIds}
            readOnly={readOnly}
            issues={byNode}
            title={draft.title}
            description={draft.description}
            onDef={onDef}
            onMeta={onMeta}
            onSelect={select}
            onEditAction={can.edit ? name => void leave(`/actions/${encodeURIComponent(name)}`) : undefined}
          />
          )}
        </div>
      )}

      {runningDraft && (
        <RunDialog
          flow={{ id: flow.id, name: flow.name, publishedVersion: flow.publishedVersion, hasDraftChanges: true }}
          canEdit
          definition={history.present.definition}
          draftOnly
          onClose={() => setRunningDraft(false)}
          onStarted={runId => { setRunningDraft(false); notify(t('flows.run.started', { name: flow.name, runId }), 'success'); go(`/${encodeURIComponent(flow.id)}?run=${encodeURIComponent(runId)}`); }}
        />
      )}
      {startingDebug && (
        <RunDialog
          flow={{ id: flow.id, name: flow.name, publishedVersion: flow.publishedVersion, hasDraftChanges: flow.origin !== 'code' }}
          canEdit
          definition={history.present.definition}
          debug={{ breakpoints: [...breakpoints], published: flow.origin === 'code' }}
          onClose={() => setStartingDebug(false)}
          onStarted={runId => { setStartingDebug(false); setMocks({}); setDebugRunId(runId); }}
        />
      )}
      {publishing && (
        <PublishDialog
          flowId={flow.id}
          onClose={() => setPublishing(false)}
          onInvalid={found => { setPublishing(false); setServerIssues(found); setProblemsOpen(true); notify(t('flows.builder.publish.invalid'), 'error'); }}
          onPublished={version => { setPublishing(false); notify(t('flows.builder.publish.done', { version: version ?? '' }), 'success'); postToHost({ type: 'qd:flow-saved', id: flow.id, name: flow.name }); onReload(); }}
        />
      )}
      {duplicating && (
        <DuplicateDialog
          flow={flow}
          onClose={() => setDuplicating(false)}
          onDone={(copy, name) => { setDuplicating(false); notify(t('flows.duplicate.done', { name }), 'success'); go(copy?.id ? `/${encodeURIComponent(copy.id)}/edit` : '/'); }}
        />
      )}
      {dialog}
    </div>
  );
}

/**
 * The builder (`/new`, `/<id>/edit`): the Visual view of a flow's draft, a canvas with a palette and a settings panel.
 * A code flow, or a user without `flows:edit`, sees it read-only. The Code view is `CodeView`.
 */
export default function BuilderPage({ id, can, go }: { id: string | null; can: Abilities; go: (to: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const catalog = useStepCatalog();
  const [epoch, setEpoch] = useState(0);
  // The answer carries the epoch it was asked for: after Reload or Publish the editor mounts only with freshly loaded data
  const load = useAsync(async () => (id ? { epoch, flow: await getFlow(api, id) } : null), [api, id, epoch]);

  if (id === null) return can.edit ? <NewFlowDialog go={go} /> : <NoAccessState permission="flows:edit" />;
  if (catalog.error || load.error) return <ErrorState title={t('flows.builder.loadFailed')} error={catalog.error ?? load.error} onRetry={() => { catalog.retry(); load.refetch(); }} />;
  if (!load.data || load.data.epoch !== epoch || !catalog.steps) return <SkeletonText lines={6} label={t('flows.loading')} />;
  return <Editor key={`${load.data.flow.id}:${epoch}`} flow={load.data.flow} steps={catalog.steps} can={can} go={go} onReload={() => setEpoch(n => n + 1)} />;
}
