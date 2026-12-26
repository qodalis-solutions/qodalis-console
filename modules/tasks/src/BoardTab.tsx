import { useCallback, useMemo, useRef, useState } from 'react';
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, closestCorners, useDroppable, useSensor, useSensors,
  type Announcements, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { EmptyState, ErrorState, FormField, SkeletonList, SubmitButton, maxLength, required, useApi, useConsole, useForm, type DropdownMenuItem } from '@qodalis/console-kit';
import { createTask, errorMessage, moveTask as moveTaskApi } from './api';
import { findTask, moveTask as moveInColumns, sameLayout, type ColumnState } from './boardModel';
import { useTasks } from './context';
import { useI18n } from './i18n';
import MoveDialog from './MoveDialog';
import { StatusDot } from './parts';
import ProjectPicker from './ProjectPicker';
import { useSelectedProject } from './useSelectedProject';
import TaskCard, { CardFace } from './TaskCard';
import { projectAbilities } from './taskView';
import { BUTTON, INPUT, Toolbar } from './ui';
import { useBoard } from './useBoard';
import type { Task } from './types';

const COLUMN = 'col:';
const containerOf = (columns: readonly ColumnState[], id: string): string | undefined =>
  id.startsWith(COLUMN) ? id.slice(COLUMN.length) : columns.find(c => c.items.some(t => t.id === id))?.id;

/** Board: a project's tasks in columns by status, dragged between and inside columns (pointer, touch or keyboard) or moved with a menu. */
export default function BoardTab() {
  const { t } = useI18n();
  const { projects, openTask, go, version } = useTasks();
  const selection = useSelectedProject();
  const project = projects?.find(p => p.key === selection.key);
  const abilities = projectAbilities(project);
  const board = useBoard(selection.key, version);
  const { notify } = useConsole();
  const [drag, setDrag] = useState<ColumnState[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [moving, setMoving] = useState<Task | null>(null);
  const origin = useRef<ColumnState[] | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } }),
  );

  const columns = useMemo(() => drag ?? board.state?.columns ?? [], [drag, board.state?.columns]);
  const taskOf = useCallback((id: string) => columns.flatMap(c => c.items).find(i => i.id === id), [columns]);

  const announcements: Announcements = useMemo(() => {
    const where = (id: string | number | undefined) => {
      const cols = drag ?? board.state?.columns ?? [];
      const key = String(id ?? '');
      const col = cols.find(c => c.id === containerOf(cols, key));
      return col?.name ?? '';
    };
    const refOf = (id: string | number) => (drag ?? board.state?.columns ?? []).flatMap(c => c.items).find(i => i.id === String(id))?.ref ?? String(id);
    return {
      onDragStart: ({ active }) => t('tasks.board.dnd.picked', { ref: refOf(active.id), status: where(active.id) }),
      onDragOver: ({ active, over }) => (over ? t('tasks.board.dnd.over', { ref: refOf(active.id), status: where(over.id) }) : undefined),
      onDragEnd: ({ active, over }) => (over ? t('tasks.board.dnd.dropped', { ref: refOf(active.id), status: where(over.id) }) : t('tasks.board.dnd.cancelled', { ref: refOf(active.id) })),
      onDragCancel: ({ active }) => t('tasks.board.dnd.cancelled', { ref: refOf(active.id) }),
    };
  }, [board.state?.columns, drag, t]);

  const onDragStart = (e: DragStartEvent) => {
    origin.current = board.state?.columns ?? null;
    board.setDragging(true);
    setActiveId(String(e.active.id));
    setDrag(board.state?.columns ?? null);
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !drag) return;
    const id = String(active.id);
    const from = containerOf(drag, id);
    const to = containerOf(drag, String(over.id));
    if (!from || !to || from === to) return;
    const target = drag.find(c => c.id === to)!;
    const overIndex = String(over.id).startsWith(COLUMN) ? target.items.length : target.items.findIndex(i => i.id === over.id);
    const translated = active.rect.current.translated;
    const below = !!translated && translated.top > over.rect.top + over.rect.height / 2;
    setDrag(moveInColumns(drag, id, to, Math.max(0, overIndex + (below && !String(over.id).startsWith(COLUMN) ? 1 : 0))));
  };

  const finish = () => {
    setActiveId(null);
    setDrag(null);
    origin.current = null;
    board.setDragging(false);
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const start = origin.current;
    let final = drag;
    if (over && final) {
      const id = String(active.id);
      const to = containerOf(final, id);
      const overContainer = containerOf(final, String(over.id));
      if (to && overContainer === to && !String(over.id).startsWith(COLUMN) && over.id !== active.id) {
        final = moveInColumns(final, id, to, final.find(c => c.id === to)!.items.findIndex(i => i.id === over.id));
      }
    } else {
      final = start;
    }
    const id = String(active.id);
    finish();
    if (!final || !start || sameLayout(final, start)) return;
    const at = findTask(final, id);
    if (at) void board.move(id, final[at.column].id, at.index);
  };

  const menuFor = (task: Task): DropdownMenuItem[] => [
    { key: 'open', label: t('tasks.card.open'), onSelect: () => openTask(task.ref) },
    ...(abilities.write ? [{ key: 'move', label: t('tasks.card.move'), onSelect: () => setMoving(task) }] : []),
  ];

  if (projects === null) return <SkeletonList items={4} label={t('tasks.loading')} />;
  if (projects.length === 0) {
    return (
      <EmptyState
        message={t('tasks.board.noProjects')}
        detail={t('tasks.board.noProjectsHint')}
        action={<button type="button" className={BUTTON} onClick={() => go('/projects')}>{t('tasks.tab.projects')}</button>}
      />
    );
  }

  return (
    <div className="space-y-3">
      <Toolbar>
        <ProjectPicker selection={selection} />
        {project && <span className="text-xs text-muted">{t('tasks.project.counts', { open: project.openCount ?? 0, total: project.taskCount ?? 0 })}</span>}
      </Toolbar>
      {project && !abilities.write && (
        <p role="note" className="rounded-lg border border-border bg-control px-3 py-2 text-xs text-muted">
          {project.archived ? t('tasks.readonly.archived') : t('tasks.readonly.role', { role: t(`tasks.role.${project.role}` as const) })}
        </p>
      )}
      {board.error && !board.state ? (
        <ErrorState title={t('tasks.board.loadFailed')} error={board.error} onRetry={() => void board.reload()} />
      ) : !board.state ? (
        <SkeletonList items={4} label={t('tasks.loading')} />
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={onDragStart}
          onDragOver={onDragOver}
          onDragEnd={onDragEnd}
          onDragCancel={finish}
          accessibility={{ announcements, screenReaderInstructions: { draggable: t('tasks.board.dnd.instructions') } }}
        >
          <div className="tasks-board -mx-4 flex gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0" role="list" aria-label={t('tasks.board.label')}>
            {columns.map(column => (
              <Column
                key={column.id}
                column={column}
                projectKey={board.state!.project.key}
                canWrite={abilities.write}
                menuFor={menuFor}
                onOpen={openTask}
                onLoadMore={() => void board.loadMore(column.id)}
                onCreated={() => board.refresh()}
              />
            ))}
          </div>
          <DragOverlay dropAnimation={null}>{activeId && taskOf(activeId) ? <div className="w-[min(18rem,80vw)]"><CardFace task={taskOf(activeId)!} overlay /></div> : null}</DragOverlay>
        </DndContext>
      )}
      {moving && (
        <MoveDialog
          task={moving}
          columns={board.state?.columns ?? []}
          onClose={() => setMoving(null)}
          onMove={(statusId, index) => { void board.move(moving.id, statusId, index).then(ok => ok && notify(t('tasks.board.moved', { ref: moving.ref }), 'success')); }}
        />
      )}
    </div>
  );
}

function Column({ column, projectKey, canWrite, menuFor, onOpen, onLoadMore, onCreated }: {
  column: ColumnState;
  projectKey: string;
  canWrite: boolean;
  menuFor: (task: Task) => DropdownMenuItem[];
  onOpen: (ref: string) => void;
  onLoadMore: () => void;
  onCreated: () => void;
}) {
  const { t, formatNumber } = useI18n();
  const { setNodeRef, isOver } = useDroppable({ id: `${COLUMN}${column.id}` });
  const [adding, setAdding] = useState(false);
  const headingId = `col-${column.id}`;
  return (
    <section
      role="listitem"
      aria-labelledby={headingId}
      className="tasks-column flex w-[82vw] max-w-[20rem] shrink-0 flex-col rounded-xl border border-border bg-background-accent sm:w-72"
    >
      <header className="flex items-center gap-2 px-3 pb-1 pt-2.5">
        <StatusDot color={column.color} />
        <h3 id={headingId} className="min-w-0 flex-1 truncate text-sm font-semibold text-heading">{column.name}</h3>
        <span className="rounded-full bg-control px-2 py-0.5 text-[11px] font-medium text-muted tabular-nums" title={t('tasks.board.count', { shown: column.items.length, total: column.total })}>
          {column.items.length < column.total ? `${formatNumber(column.items.length)} / ${formatNumber(column.total)}` : formatNumber(column.total)}
          <span className="sr-only"> {t('tasks.board.tasks', { count: column.total })}</span>
        </span>
        {canWrite && (
          <button type="button" aria-label={t('tasks.board.addIn', { status: column.name })} title={t('tasks.board.addIn', { status: column.name })} aria-expanded={adding} onClick={() => setAdding(a => !a)} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-control-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
            <span aria-hidden className="text-base leading-none">+</span>
          </button>
        )}
      </header>
      {adding && <QuickAdd column={column} projectKey={projectKey} onDone={() => { setAdding(false); onCreated(); }} onCancel={() => setAdding(false)} />}
      <SortableContext items={column.items.map(i => i.id)} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} aria-label={column.name} className={`flex min-h-[4rem] flex-1 flex-col gap-2 px-2 pb-2 pt-1 ${isOver ? 'rounded-lg bg-control/60' : ''}`}>
          {column.items.map(task => <TaskCard key={task.id} task={task} draggable={canWrite} menu={menuFor(task)} onOpen={() => onOpen(task.ref)} />)}
          {column.items.length === 0 && (
            <li className="rounded-lg border border-dashed border-border px-3 py-5 text-center text-xs text-subtle">
              {canWrite ? t('tasks.board.emptyColumnWrite') : t('tasks.board.emptyColumn')}
            </li>
          )}
        </ul>
      </SortableContext>
      {column.items.length < column.total && (
        <div className="px-2 pb-2">
          <button type="button" className={`${BUTTON} w-full`} onClick={onLoadMore}>{t('tasks.board.loadMore', { count: column.total - column.items.length })}</button>
        </div>
      )}
    </section>
  );
}

/** A title and Enter: a new task at the top of the column. */
function QuickAdd({ column, projectKey, onDone, onCancel }: { column: ColumnState; projectKey: string; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const form = useForm({ initial: { title: '' }, rules: { title: [required(), maxLength(300)] } });
  return (
    <form
      id={form.formId}
      noValidate
      className="space-y-2 px-2 pb-1"
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); } }}
      onSubmit={form.handleSubmit(async v => {
        try {
          const created = await createTask(api, { project: projectKey, title: v.title.trim(), statusId: column.id });
          // A new task lands at the end of its column; the quick add is at the top, so it goes there
          const first = column.items[0];
          if (first) await moveTaskApi(api, created.ref, { statusId: column.id, before: first.id }).catch(() => undefined);
          notify(t('tasks.board.created', { ref: created.ref }), 'success');
          onDone();
        } catch (e) {
          notify(errorMessage(e), 'error');
        }
      })}
    >
      <FormField form={form} name="title" label={t('tasks.board.quickAdd')} className="[&>label]:sr-only">
        {p => <input {...p} autoFocus placeholder={t('tasks.board.quickAddPlaceholder')} className={INPUT} />}
      </FormField>
      <div className="flex gap-2">
        <SubmitButton form={form} requireDirty labels={{ title: t('tasks.field.title') }}>{t('tasks.add')}</SubmitButton>
        <button type="button" className={BUTTON} onClick={onCancel}>{t('tasks.cancel')}</button>
      </div>
    </form>
  );
}
