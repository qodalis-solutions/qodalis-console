import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import {
  EmptyState, ErrorState, FormField, GROUPS_PATH, Modal, Select, type SelectOption, SkeletonList, SubmitButton, maxLength, required, useApi, useConfirm, useConsole, useForm, useUserOptions,
} from '@qodalis/console-kit';
import {
  addLabel, addStatus, deleteLabel, deleteStatus, errorCode, errorMessage, getMembers, listLabels, listStatuses, orderStatuses, saveMembers, updateLabel, updateStatus,
} from './api';
import { useI18n } from './i18n';
import { FlowIcon, StatusDot } from './parts';
import { BUTTON, DANGER_BUTTON, INPUT, PRIMARY_BUTTON } from './ui';
import { CATEGORIES, ROLES, type Category, type Label, type Member, type MemberKind, type Project, type Role, type Status } from './types';

interface EditorProps {
  project: Project;
  manage: boolean;
  onChanged: () => void;
}

// ------------------------------------------------------------------------------------------------ members

/** The groups of the users plugin by name (empty, and `available` false, without the plugin or the permission). */
function useGroupNames(): { available: boolean; names: string[] } {
  const api = useApi();
  const [state, setState] = useState<{ available: boolean; names: string[] }>({ available: true, names: [] });
  useEffect(() => {
    let live = true;
    api.get<unknown>(`${GROUPS_PATH}?page=1&size=100`, { quiet: true }).then(
      answer => {
        const rows = Array.isArray(answer) ? answer : ((answer as { items?: unknown[] })?.items ?? []);
        if (live) setState({ available: true, names: rows.map(r => (r as { name?: unknown })?.name).filter((n): n is string => typeof n === 'string' && n !== '') });
      },
      () => live && setState({ available: false, names: [] }),
    );
    return () => { live = false; };
  }, [api]);
  return state;
}

/** Where the flows plugin lists its flows (the people who may read them see them; the Flow kind needs it). */
const FLOWS_API = '/api/v1/qcli/flows';

interface FlowRow { id: string; name: string; title?: string }

/**
 * The flows the person may read, searched on the server, for the members editor's Flow kind. `available` is false without
 * the flows plugin (404) or without `flows:read`: the kind is then not offered. Nothing is requested without the permission.
 */
function useFlowOptions(): { available: boolean; options: SelectOption[]; loading: boolean; onSearch: (q: string) => void } {
  const api = useApi();
  const { hasPermission } = useConsole();
  const allowed = hasPermission('flows:read');
  const [state, setState] = useState<{ available: boolean; rows: FlowRow[]; loading: boolean }>({ available: false, rows: [], loading: allowed });
  const seq = useRef(0);
  const search = useCallback((q: string) => {
    if (!allowed) return;
    const mine = ++seq.current;
    const params = new URLSearchParams({ page: '1', size: '30' });
    if (q.trim()) params.set('q', q.trim());
    api.get<unknown>(`${FLOWS_API}?${params}`, { quiet: true }).then(
      answer => {
        const rows = (Array.isArray(answer) ? answer : (answer as { items?: unknown })?.items) as FlowRow[] | undefined;
        if (mine === seq.current && Array.isArray(rows)) setState({ available: true, rows, loading: false });
      },
      () => mine === seq.current && setState(prev => (q.trim() !== '' ? { ...prev, loading: false } : { available: false, rows: [], loading: false })),
    );
  }, [api, allowed]);
  useEffect(() => { search(''); }, [search]);
  const options = state.rows.map(r => ({ value: r.id, label: r.title || r.name, description: r.name, mono: true }));
  return { available: allowed && state.available, options, loading: state.loading, onSearch: search };
}

const sameMembers = (a: readonly Member[], b: readonly Member[]) =>
  a.length === b.length && a.every((m, i) => m.kind === b[i].kind && m.subjectId === b[i].subjectId && m.role === b[i].role);

/** Members of a project: people and groups with a role. The whole list is saved at once (a project keeps at least one admin). */
export function MembersEditor({ project, manage, onChanged }: EditorProps) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const [saved, setSaved] = useState<Member[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    getMembers(api, project.key).then(page => { setSaved(page.items); setMembers(page.items); setError(null); }, e => setError(e));
  }, [api, project.key]);
  useEffect(load, [load]);

  const dirty = saved !== null && !sameMembers(saved, members);
  // A flow with the admin role does not count: the project keeps a person or a group as admin
  const hasAdmin = members.some(m => m.role === 'admin' && m.kind !== 'flow');
  const invalid = dirty && !hasAdmin ? t('tasks.members.needAdmin') : null;

  const save = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const page = await saveMembers(api, project.key, members);
      setSaved(page.items);
      setMembers(page.items);
      notify(t('tasks.settings.saved'), 'success');
      onChanged();
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (error && !saved) return <ErrorState title={t('tasks.members.loadFailed')} error={error} onRetry={load} />;
  if (!saved) return <SkeletonList items={3} label={t('tasks.loading')} />;

  // The server names a flow by its id once the flow is gone
  const flowGone = (m: Member) => m.kind === 'flow' && (!m.name || m.name === m.subjectId);
  const nameOf = (m: Member) => (flowGone(m) ? t('tasks.flow.deleted') : m.name ?? m.subjectId);
  const remove = (m: Member) => {
    if (m.kind !== 'flow') return setMembers(prev => prev.filter(x => x !== m));
    void confirm({
      title: t('tasks.members.removeFlowTitle', { name: nameOf(m) }),
      message: t('tasks.members.removeFlowMessage'),
      confirmLabel: t('tasks.members.removeShort'),
      tone: 'danger',
      onConfirm: () => setMembers(prev => prev.filter(x => x !== m)),
    });
  };
  return (
    <div className="space-y-4">
      {dialog}
      <p className="text-xs text-muted">{project.private ? t('tasks.members.hintPrivate') : t('tasks.members.hintPublic')}</p>
      {members.length === 0 ? (
        <EmptyState message={t('tasks.members.empty')} detail={manage ? t('tasks.members.emptyHint') : undefined} />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {members.map(m => (
            <li key={`${m.kind}:${m.subjectId}`} className="flex flex-wrap items-center gap-3 px-3 py-2">
              {m.kind === 'flow' ? <FlowIcon className="h-4 w-4" /> : <span aria-hidden>{m.kind === 'group' ? '👥' : '👤'}</span>}
              <span className="min-w-0 flex-1 truncate text-sm text-text">{nameOf(m)}<span className="ml-2 text-xs text-subtle">{t(`tasks.members.${m.kind}` as const)}</span></span>
              <Select<Role>
                label={t('tasks.members.roleOf', { name: nameOf(m) })}
                value={m.role}
                disabled={!manage}
                onChange={role => setMembers(prev => prev.map(x => (x === m ? { ...x, role } : x)))}
                options={ROLES.map(r => ({ value: r, label: t(`tasks.role.${r}` as const) }))}
              />
              {manage && <button type="button" className={BUTTON} aria-label={t('tasks.members.remove', { name: nameOf(m) })} onClick={() => remove(m)}>{t('tasks.members.removeShort')}</button>}
            </li>
          ))}
        </ul>
      )}
      {manage && <AddMember existing={members} onAdd={m => setMembers(prev => [...prev, m])} />}
      {problem && <p role="alert" className="text-xs text-error">{problem}</p>}
      {manage && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={PRIMARY_BUTTON} disabled={!dirty || !!invalid || saving} title={invalid ?? undefined} onClick={() => void save()}>{t('tasks.save')}</button>
          {dirty && <button type="button" className={BUTTON} onClick={() => setMembers(saved)}>{t('tasks.members.discard')}</button>}
          {invalid && <span role="status" className="text-xs text-warning">{invalid}</span>}
        </div>
      )}
    </div>
  );
}

function AddMember({ existing, onAdd }: { existing: readonly Member[]; onAdd: (member: Member) => void }) {
  const { t } = useI18n();
  const users = useUserOptions();
  const groups = useGroupNames();
  const flows = useFlowOptions();
  const [kind, setKind] = useState<MemberKind>('user');
  const [subject, setSubject] = useState('');
  const [role, setRole] = useState<Role>('member');
  const taken = (id: string) => existing.some(m => m.kind === kind && (m.subjectId.toLowerCase() === id.toLowerCase() || (m.name ?? '').toLowerCase() === id.toLowerCase()));
  const options = (kind === 'user' ? users.options : kind === 'flow' ? flows.options : groups.names.map(n => ({ value: n, label: n }))).filter(o => !taken(o.value));
  const available = kind === 'user' ? users.available : kind === 'flow' ? flows.available : groups.available;
  const label = t(kind === 'user' ? 'tasks.members.pickUser' : kind === 'flow' ? 'tasks.members.pickFlow' : 'tasks.members.pickGroup');
  const add = () => {
    const id = subject.trim();
    if (!id || taken(id)) return;
    // A flow is kept by its id; its name (the flow's own, not the title) is what the list shows until it is saved
    const name = kind === 'flow' ? flows.options.find(o => o.value === id)?.description ?? id : id;
    onAdd({ kind, subjectId: id, name, role });
    setSubject('');
  };
  const kinds = [
    { value: 'user' as const, label: t('tasks.members.user') },
    { value: 'group' as const, label: t('tasks.members.group') },
    ...(flows.available ? [{ value: 'flow' as const, label: t('tasks.members.flow') }] : []),
  ];
  return (
    <fieldset className="rounded-xl border border-dashed border-border p-3">
      <legend className="px-1 text-xs font-medium text-muted">{t('tasks.members.add')}</legend>
      <div className="flex flex-wrap items-end gap-2">
        <Select<MemberKind> label={t('tasks.members.kind')} value={kind} onChange={k => { setKind(k); setSubject(''); }} options={kinds} />
        {available ? (
          <Select<string>
            label={label}
            placeholder={label}
            value={subject || null}
            onChange={setSubject}
            options={options}
            searchable
            loading={kind === 'user' ? users.loading : kind === 'flow' && flows.loading}
            onSearch={kind === 'user' ? users.onSearch : kind === 'flow' ? flows.onSearch : undefined}
          />
        ) : (
          <input aria-label={label} placeholder={label} value={subject} onChange={e => setSubject(e.target.value)} className={`${INPUT} w-48`} />
        )}
        <Select<Role> label={t('tasks.members.role')} value={role} onChange={setRole} options={ROLES.map(r => ({ value: r, label: t(`tasks.role.${r}` as const) }))} />
        <button type="button" className={BUTTON} disabled={!subject.trim()} onClick={add}>{t('tasks.add')}</button>
      </div>
    </fieldset>
  );
}

// ------------------------------------------------------------------------------------------------ statuses

/** The workflow: statuses in order (drag the handle, or the arrows), each with a category; deleting one moves its tasks to another. */
export function StatusesEditor({ project, manage, onChanged }: EditorProps) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const [items, setItems] = useState<Status[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [removing, setRemoving] = useState<Status | null>(null);

  const load = useCallback(() => {
    listStatuses(api, project.key).then(page => { setItems(page.items); setError(null); }, e => setError(e));
  }, [api, project.key]);
  useEffect(load, [load]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const reorder = async (next: Status[]) => {
    const before = items;
    setItems(next);
    try {
      const page = await orderStatuses(api, project.key, next.map(s => s.id));
      setItems(page.items);
      onChanged();
    } catch (e) {
      setItems(before);
      notify(errorMessage(e), 'error');
      load();
    }
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!items || !over || active.id === over.id) return;
    void reorder(arrayMove(items, items.findIndex(s => s.id === active.id), items.findIndex(s => s.id === over.id)));
  };

  if (error && !items) return <ErrorState title={t('tasks.statuses.loadFailed')} error={error} onRetry={load} />;
  if (!items) return <SkeletonList items={4} label={t('tasks.loading')} />;

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted">{t('tasks.statuses.hint')}</p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={items.map(s => s.id)} strategy={verticalListSortingStrategy}>
          <ol aria-label={t('tasks.settings.statuses')} className="space-y-2">
            {items.map((status, index) => (
              <StatusRow
                key={status.id}
                status={status}
                project={project.key}
                manage={manage}
                first={index === 0}
                last={index === items.length - 1}
                onMove={step => void reorder(arrayMove(items, index, index + step))}
                onRemove={() => setRemoving(status)}
                onChanged={() => { load(); onChanged(); }}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {manage && items.length < 20 && <AddStatus project={project.key} onAdded={() => { load(); onChanged(); }} />}
      {manage && items.length >= 20 && <p className="text-xs text-subtle">{t('tasks.statuses.limit')}</p>}
      {removing && <RemoveStatus project={project.key} status={removing} others={items.filter(s => s.id !== removing.id)} onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); load(); onChanged(); }} />}
    </div>
  );
}

function StatusRow({ status, project, manage, first, last, onMove, onRemove, onChanged }: {
  status: Status; project: string; manage: boolean; first: boolean; last: boolean; onMove: (step: -1 | 1) => void; onRemove: () => void; onChanged: () => void;
}) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: status.id, disabled: !manage });
  const [name, setName] = useState(status.name);
  // The name the server has now replaces a draft (another save, another person)
  const [seen, setSeen] = useState(status.name);
  if (seen !== status.name) {
    setSeen(status.name);
    setName(status.name);
  }
  const change = async (patch: { name?: string; category?: string }) => {
    try {
      await updateStatus(api, project, status.id, patch);
      onChanged();
    } catch (e) {
      setName(status.name);
      notify(errorMessage(e), 'error');
    }
  };
  const commit = () => {
    const next = name.trim();
    if (!next) return setName(status.name);
    if (next !== status.name) void change({ name: next });
  };
  return (
    <li ref={setNodeRef} style={{ transform: transform ? `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)` : undefined, transition, opacity: isDragging ? 0.5 : undefined }} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2">
      {manage && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={t('tasks.statuses.drag', { name: status.name })}
          title={t('tasks.statuses.drag', { name: status.name })}
          className="cursor-grab touch-none rounded px-1 text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          <span aria-hidden>⠿</span>
        </button>
      )}
      <StatusDot color={status.color} />
      <input
        aria-label={t('tasks.statuses.name')}
        value={name}
        disabled={!manage}
        maxLength={50}
        onChange={e => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') setName(status.name); }}
        aria-invalid={name.trim() === '' || undefined}
        className={`${INPUT} min-w-0 flex-1 basis-40`}
      />
      <Select<Category>
        label={t('tasks.statuses.category', { name: status.name })}
        value={status.category}
        disabled={!manage}
        onChange={category => { if (category !== status.category) void change({ category }); }}
        options={CATEGORIES.map(c => ({ value: c, label: t(`tasks.category.${c}` as const) }))}
      />
      {manage && (
        <span className="flex items-center gap-1">
          <button type="button" className={BUTTON} disabled={first} aria-label={t('tasks.statuses.up', { name: status.name })} title={t('tasks.statuses.up', { name: status.name })} onClick={() => onMove(-1)}>↑</button>
          <button type="button" className={BUTTON} disabled={last} aria-label={t('tasks.statuses.down', { name: status.name })} title={t('tasks.statuses.down', { name: status.name })} onClick={() => onMove(1)}>↓</button>
          <button type="button" className={BUTTON} aria-label={t('tasks.statuses.delete', { name: status.name })} onClick={onRemove}>{t('tasks.delete.button')}</button>
        </span>
      )}
    </li>
  );
}

function AddStatus({ project, onAdded }: { project: string; onAdded: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const form = useForm({ initial: { name: '', category: 'todo' as Category }, rules: { name: [required(), maxLength(50)] } });
  return (
    <form id={form.formId} noValidate onSubmit={form.handleSubmit(async v => { await addStatus(api, project, { name: v.name.trim(), category: v.category }); form.reset(); onAdded(); })} className="flex flex-wrap items-start gap-2 rounded-xl border border-dashed border-border p-3">
      <FormField form={form} name="name" label={t('tasks.statuses.new')} className="min-w-[10rem] flex-1">{p => <input {...p} className={INPUT} />}</FormField>
      <FormField form={form} name="category" label={t('tasks.statuses.categoryLabel')}>
        {p => <Select<Category> id={p.id} size="md" label={t('tasks.statuses.categoryLabel')} value={p.value} onChange={c => form.setValue('category', c)} options={CATEGORIES.map(c => ({ value: c, label: t(`tasks.category.${c}` as const) }))} />}
      </FormField>
      <div className="self-end"><SubmitButton form={form} labels={{ name: t('tasks.statuses.new') }}>{t('tasks.add')}</SubmitButton></div>
      {form.submitError && <p role="alert" className="basis-full text-xs text-error">{form.submitError}</p>}
    </form>
  );
}

/** A status goes only with a place for its tasks: "Move its tasks to" is required. */
function RemoveStatus({ project, status, others, onClose, onDone }: { project: string; status: Status; others: Status[]; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const [moveTo, setMoveTo] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t('tasks.statuses.deleteTitle', { name: status.name })}
      actions={(
        <>
          <button type="button" className={BUTTON} onClick={onClose}>{t('tasks.cancel')}</button>
          <button
            type="button"
            className={DANGER_BUTTON}
            disabled={!moveTo || busy}
            title={moveTo ? undefined : t('tasks.statuses.pickTarget')}
            onClick={async () => {
              setBusy(true);
              setProblem(null);
              try {
                await deleteStatus(api, project, status.id, moveTo!);
                onDone();
              } catch (e) {
                setProblem(errorCode(e) === 'last_of_category' ? t('tasks.statuses.lastOfCategory') : errorMessage(e));
                setBusy(false);
              }
            }}
          >
            {t('tasks.statuses.deleteConfirm')}
          </button>
        </>
      )}
    >
      <div className="space-y-3">
        <p className="text-sm text-text">{t('tasks.statuses.deleteMessage')}</p>
        <div className="space-y-1 text-xs text-muted">
          <label htmlFor="move-to-status">{t('tasks.statuses.moveTo')}</label>
          <Select<string> id="move-to-status" size="md" width="full" label={t('tasks.statuses.moveTo')} placeholder={t('tasks.statuses.pickTarget')} value={moveTo} onChange={setMoveTo} options={others.map(s => ({ value: s.id, label: s.name, icon: <StatusDot color={s.color} /> }))} />
        </div>
        {problem && <p role="alert" className="text-xs text-error">{problem}</p>}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ labels

/** Labels of the project: add, rename, delete (a task keeps nothing of a deleted label). */
export function LabelsEditor({ project, manage, onChanged }: EditorProps) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const [items, setItems] = useState<Label[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    listLabels(api, project.key).then(page => { setItems(page.items); setError(null); }, e => setError(e));
  }, [api, project.key]);
  useEffect(load, [load]);
  const form = useForm({ initial: { name: '' }, rules: { name: [required(), maxLength(50)] } });
  const taken = useMemo(() => new Set((items ?? []).map(l => l.name.toLowerCase())), [items]);

  if (error && !items) return <ErrorState title={t('tasks.labels.loadFailed')} error={error} onRetry={load} />;
  if (!items) return <SkeletonList items={3} label={t('tasks.loading')} />;

  return (
    <div className="space-y-4">
      {dialog}
      {items.length === 0 ? (
        <EmptyState message={t('tasks.labels.empty')} detail={manage ? t('tasks.labels.emptyHint') : undefined} />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {items.map(label => (
            <LabelRow
              key={label.id}
              label={label}
              manage={manage}
              taken={taken}
              onRename={async name => { try { await updateLabel(api, project.key, label.id, { name }); load(); onChanged(); } catch (e) { notify(errorMessage(e), 'error'); } }}
              onDelete={() => void confirm({
                title: t('tasks.labels.deleteTitle', { name: label.name }),
                message: t('tasks.labels.deleteMessage'),
                confirmLabel: t('tasks.delete.confirm'),
                tone: 'danger',
                onConfirm: async () => { try { await deleteLabel(api, project.key, label.id); load(); onChanged(); } catch (e) { notify(errorMessage(e), 'error'); } },
              })}
            />
          ))}
        </ul>
      )}
      {manage && items.length < 50 && (
        <form
          id={form.formId}
          noValidate
          className="flex flex-wrap items-start gap-2 rounded-xl border border-dashed border-border p-3"
          onSubmit={form.handleSubmit(async v => {
            if (taken.has(v.name.trim().toLowerCase())) { form.setServerError('name', t('tasks.labels.taken')); return; }
            await addLabel(api, project.key, { name: v.name.trim() });
            form.reset();
            load();
            onChanged();
          })}
        >
          <FormField form={form} name="name" label={t('tasks.labels.new')} className="min-w-[10rem] flex-1">{p => <input {...p} className={INPUT} />}</FormField>
          <div className="self-end"><SubmitButton form={form} labels={{ name: t('tasks.labels.new') }}>{t('tasks.add')}</SubmitButton></div>
        </form>
      )}
    </div>
  );
}

function LabelRow({ label, manage, taken, onRename, onDelete }: { label: Label; manage: boolean; taken: Set<string>; onRename: (name: string) => void; onDelete: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(label.name);
  const [seen, setSeen] = useState(label.name);
  if (seen !== label.name) {
    setSeen(label.name);
    setName(label.name);
  }
  const clash = name.trim().toLowerCase() !== label.name.toLowerCase() && taken.has(name.trim().toLowerCase());
  const commit = () => {
    const next = name.trim();
    if (!next || clash) return setName(label.name);
    if (next !== label.name) onRename(next);
  };
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2">
      <input
        aria-label={t('tasks.labels.name')}
        value={name}
        disabled={!manage}
        maxLength={50}
        onChange={e => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') setName(label.name); }}
        aria-invalid={clash || name.trim() === '' || undefined}
        className={`${INPUT} min-w-0 flex-1 basis-40`}
      />
      {clash && <span role="alert" className="text-xs text-error">{t('tasks.labels.taken')}</span>}
      {manage && <button type="button" className={BUTTON} aria-label={t('tasks.labels.delete', { name: label.name })} onClick={onDelete}>{t('tasks.delete.button')}</button>}
    </li>
  );
}
