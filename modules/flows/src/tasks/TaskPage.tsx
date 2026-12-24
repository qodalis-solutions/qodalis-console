import { useMemo, useState } from 'react';
import {
  ActorsPicker, Badge, ErrorState, ExtensionLink, Modal, NoAccessState, PageHeader, SchemaForm, SkeletonText, applyParameterDefaults, parametersToSchema, useApi, useAsync,
  useConfirm, useConsole, useLiveReload, validateParameterValues,
} from '@qodalis/console-kit';
import { cancelTask, claimTask, completeTask, errorCode, errorMessage, getTask, reassignTask, releaseTask } from '../api';
import { NONE } from '../flowParts';
import type { Abilities } from '../flowsView';
import { useI18n } from '../i18n';
import type { FlowActors, FlowTask, TaskOutcome } from '../types';
import { BUTTON, INPUT, PRIMARY_BUTTON } from '../ui';
import { TaskStateBadge, actorLines, isMe, personName } from './taskParts';

const STYLE: Record<string, string> = {
  primary: PRIMARY_BUTTON,
  danger: 'px-3 py-1.5 text-xs font-medium bg-error/15 enabled:hover:bg-error/25 text-error border border-error/40 rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error/50',
  success: 'px-3 py-1.5 text-xs font-medium bg-success/15 enabled:hover:bg-success/25 text-success border border-success/40 rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/50',
  warning: 'px-3 py-1.5 text-xs font-medium bg-warning/15 enabled:hover:bg-warning/25 text-warning border border-warning/40 rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning/50',
  default: BUTTON,
};
const buttonClass = (o: TaskOutcome) => STYLE[o.style ?? 'default'] ?? BUTTON;

function ReassignDialog({ task, onClose, onDone }: { task: FlowTask; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const [actors, setActors] = useState<FlowActors | undefined>(task.actors);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title={t('flows.tasks.reassign.title')}
      actions={
        <>
          <button type="button" className={BUTTON} onClick={onClose}>{t('flows.cancel')}</button>
          <button type="button" className={PRIMARY_BUTTON} disabled={busy || !actors} onClick={async () => {
            setBusy(true);
            try {
              await reassignTask(api, task.id, actors ?? {});
              notify(t('flows.tasks.done.reassign'), 'success');
              onDone();
            } catch (err) {
              notify(errorMessage(err), 'error');
            } finally {
              setBusy(false);
            }
          }}>{t('flows.tasks.reassign')}</button>
        </>
      }
    >
      <ActorsPicker value={actors} onChange={setActors} label={t('flows.tasks.view.actors')} />
    </Modal>
  );
}

function Detail({ task, can, onChanged }: { task: FlowTask; can: Abilities; onChanged: () => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify, user } = useConsole();
  const { confirm, dialog } = useConfirm();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [comment, setComment] = useState('');
  // The form's errors show once the person has started filling it in (a fresh form is not shouted at)
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reassigning, setReassigning] = useState(false);
  const open = task.status === 'open';
  const mine = isMe(task.claimedBy, user);
  const blocked = !!task.claimedBy && !mine;
  const form = useMemo(() => task.form ?? [], [task.form]);
  const schema = useMemo(() => parametersToSchema(form), [form]);
  const problems = useMemo(() => validateParameterValues(form, values), [form, values]);
  const lines = actorLines(task.actors, t);

  const run = async (work: () => Promise<unknown>, done: 'claim' | 'release' | 'complete' | 'cancel') => {
    setBusy(true);
    try {
      await work();
      notify(t(`flows.tasks.done.${done}` as const), 'success');
      onChanged();
    } catch (err) {
      if (errorCode(err) === 'conflict' || errorCode(err) === 'task_closed') {
        notify(t('flows.tasks.error.conflict'), 'info');
        onChanged();
      } else {
        notify(errorMessage(err), 'error');
      }
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    const ok = await confirm({ title: t('flows.tasks.cancel.title'), message: t('flows.tasks.cancel.message'), confirmLabel: t('flows.tasks.cancel'), cancelLabel: t('flows.tasks.cancel.keep'), tone: 'danger' });
    if (ok) await run(() => cancelTask(api, task.id), 'cancel');
  };
  const outcomes = task.outcomes?.length ? task.outcomes : [{ name: 'approve', title: undefined }, { name: 'reject', title: undefined, style: 'danger' as const }];

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-3xl">
      <section className="rounded-xl border border-border bg-surface p-4 space-y-3" aria-label={task.title}>
        <div className="flex flex-wrap items-center gap-2">
          <TaskStateBadge task={task} />
          <ExtensionLink to={`/${encodeURIComponent(task.flowId)}`} className="font-mono text-xs text-accent underline">{task.flowName}</ExtensionLink>
          <ExtensionLink to={`/${encodeURIComponent(task.flowId)}?run=${encodeURIComponent(task.runId)}`} className="text-xs text-accent underline">{t('flows.tasks.view.openRun')}</ExtensionLink>
          {task.dueAt && <span className="text-xs text-muted">{t('flows.tasks.view.due', { when: formatDate(task.dueAt) })}</span>}
        </div>
        {task.description && <p className="text-sm text-text whitespace-pre-wrap break-words">{task.description}</p>}
        <dl className="grid gap-2 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-subtle">{t('flows.tasks.view.actors')}</dt>
            <dd className="text-text space-y-0.5">{lines ? lines.map(l => <div key={l}>{l}</div>) : <span className="text-muted">{t('flows.tasks.view.anyone')}</span>}</dd>
          </div>
          <div>
            <dt className="text-subtle">{t('flows.tasks.col.claimedBy')}</dt>
            <dd className="text-text">{task.claimedBy ? personName(task.claimedBy) ?? NONE : t('flows.tasks.view.notClaimed')}</dd>
          </div>
        </dl>
        {open && (
          <div className="flex flex-wrap gap-2">
            {!task.claimedBy && <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(() => claimTask(api, task.id), 'claim')}>{t('flows.tasks.view.claim')}</button>}
            {mine && <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(() => releaseTask(api, task.id), 'release')}>{t('flows.tasks.view.release')}</button>}
            {can.admin && <button type="button" className={BUTTON} disabled={busy} onClick={() => setReassigning(true)}>{t('flows.tasks.reassign')}</button>}
            {can.admin && <button type="button" className={`${BUTTON} text-error`} disabled={busy} onClick={() => void cancel()}>{t('flows.tasks.cancel')}</button>}
          </div>
        )}
      </section>

      {open ? (
        <section className="rounded-xl border border-border bg-surface p-4 space-y-3" aria-label={t('flows.tasks.view.outcomes')}>
          {blocked && <p role="status" className="text-xs text-warning">{t('flows.tasks.view.mustClaim')}</p>}
          {form.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-subtle">{t('flows.tasks.view.form')}</h3>
              <SchemaForm schema={schema} value={applyParameterDefaults(form, values)} errors={touched ? problems : {}} disabled={blocked} onChange={v => { setTouched(true); setValues(v); }} />
            </div>
          )}
          <div className="space-y-1 text-xs">
            <label htmlFor="task-comment" className="block text-muted">{t('flows.tasks.view.comment')}</label>
            <textarea id="task-comment" rows={2} className={INPUT} value={comment} disabled={blocked} onChange={e => setComment(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('flows.tasks.view.outcomes')}>
            {outcomes.map(o => (
              <button
                key={o.name}
                type="button"
                className={buttonClass(o)}
                disabled={busy || blocked || Object.keys(problems).length > 0}
                onClick={() => void run(() => completeTask(api, task.id, { outcome: o.name, ...(form.length > 0 ? { values: applyParameterDefaults(form, values) } : {}), ...(comment.trim() ? { comment: comment.trim() } : {}) }), 'complete')}
              >
                {o.title || o.name}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section className="rounded-xl border border-border bg-surface p-4 space-y-2 text-xs" aria-label={t('flows.tasks.view.outcomes')}>
          {task.status === 'completed' && <p className="text-sm text-text">{t('flows.tasks.view.result', { outcome: outcomes.find(o => o.name === task.outcome)?.title || task.outcome || NONE, name: personName(task.completedBy) ?? NONE })}{task.completedAt && <span className="ml-2 text-muted">{formatDate(task.completedAt)}</span>}</p>}
          {task.comment && <p className="text-muted break-words">{task.comment}</p>}
          {task.values && Object.keys(task.values).length > 0 && <pre className="rounded-lg bg-control p-3 font-mono text-text overflow-auto">{JSON.stringify(task.values, null, 2)}</pre>}
          {task.status !== 'completed' && <Badge variant="neutral">{t(`flows.tasks.status.${task.status}` as const)}</Badge>}
        </section>
      )}
      {reassigning && <ReassignDialog task={task} onClose={() => setReassigning(false)} onDone={() => { setReassigning(false); onChanged(); }} />}
      {dialog}
    </div>
  );
}

/** `/x/flows/tasks/<id>`: one task with its form, outcome buttons, comment, claim and release (admins also reassign and cancel). */
export default function TaskPage({ id, can }: { id: string; can: Abilities }) {
  const { t } = useI18n();
  const api = useApi();
  const load = useAsync(() => getTask(api, id), [api, id]);
  useLiveReload('flow:task-*', load.refresh, { delay: 500 });
  if (!can.tasks) return <NoAccessState permission="flows:tasks" />;
  const task = load.data;
  return (
    <>
      <PageHeader title={task ? t('flows.tasks.view.title', { title: task.title }) : t('flows.tasks.title')} actions={<ExtensionLink to="/tasks" className={BUTTON}>{t('flows.tasks.title')}</ExtensionLink>} />
      {load.error && !task ? (
        <div className="p-4 sm:p-6"><ErrorState title={t('flows.tasks.view.loadFailed')} error={load.error} onRetry={load.refetch} /></div>
      ) : !task ? (
        <div className="p-4 sm:p-6"><SkeletonText lines={6} label={t('flows.loading')} /></div>
      ) : (
        <Detail key={`${task.id}:${task.status}:${personName(task.claimedBy) ?? ''}`} task={task} can={can} onChanged={load.refresh} />
      )}
    </>
  );
}
