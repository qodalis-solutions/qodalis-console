import { forwardRef, memo, useMemo, type KeyboardEvent } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { DropdownMenu, type DropdownMenuItem } from '@qodalis/console-kit';
import { useI18n } from './i18n';
import { AvatarStack, DueText, LabelChip, PriorityBadge } from './parts';
import type { Task } from './types';

/** The face of a card: reference, title, priority, assignees, labels, due date in relative words, subtask count. */
export const CardFace = forwardRef<HTMLDivElement, { task: Task; menu?: DropdownMenuItem[]; onOpen?: () => void; overlay?: boolean }>(function CardFace({ task, menu, onOpen, overlay }, ref) {
  const { t } = useI18n();
  return (
    <div ref={ref} className={`tasks-card rounded-lg border border-border bg-surface p-2.5 text-left shadow-sm ${overlay ? 'cursor-grabbing shadow-xl ring-2 ring-primary/60' : ''}`}>
      <div className="flex items-start gap-2">
        <span className="font-mono text-[11px] text-muted">{task.ref}</span>
        <span className="ml-auto flex items-center gap-1.5">
          <PriorityBadge priority={task.priority} />
          {menu && menu.length > 0 && (
            <DropdownMenu items={menu} label={t('tasks.card.actions', { ref: task.ref })} align="end" buttonClassName="-my-1 -mr-1 inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-control-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
              <span aria-hidden>⋯</span>
            </DropdownMenu>
          )}
        </span>
      </div>
      {onOpen ? (
        <button type="button" onClick={onOpen} className="mt-1 block w-full break-words text-left text-sm font-medium leading-snug text-heading hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
          {task.title}
        </button>
      ) : (
        <div className="mt-1 break-words text-sm font-medium leading-snug text-heading">{task.title}</div>
      )}
      {task.labels.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{task.labels.map(l => <LabelChip key={l.id} label={l} />)}</div>}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <DueText task={task} />
        {task.subtaskCount > 0 && <span className="inline-flex items-center gap-1 text-[11px] text-muted" title={t('tasks.card.subtasks', { count: task.subtaskCount })}><span aria-hidden>⧉</span>{task.subtaskCount}<span className="sr-only"> {t('tasks.card.subtasks', { count: task.subtaskCount })}</span></span>}
        <span className="ml-auto"><AvatarStack people={task.assignees} /></span>
      </div>
    </div>
  );
});

/** A card that can be dragged (pointer, touch, or the keyboard: focus it, Space to lift, arrows to move, Space to drop). */
function TaskCard({ task, draggable, canMove, onOpen, onMove }: { task: Task; draggable: boolean; canMove: boolean; onOpen: (ref: string) => void; onMove: (task: Task) => void }) {
  const { t } = useI18n();
  const menu = useMemo<DropdownMenuItem[]>(() => [
    { key: 'open', label: t('tasks.card.open'), onSelect: () => onOpen(task.ref) },
    ...(canMove ? [{ key: 'move', label: t('tasks.card.move'), onSelect: () => onMove(task) }] : []),
  ], [t, task, canMove, onOpen, onMove]);
  const open = () => onOpen(task.ref);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, disabled: !draggable });
  const keyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    (listeners?.onKeyDown as ((e: KeyboardEvent<HTMLDivElement>) => void) | undefined)?.(e);
    if (e.key === 'Enter' && e.target === e.currentTarget && !isDragging) {
      e.preventDefault();
      open();
    }
  };
  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)` : undefined, transition, opacity: isDragging ? 0.4 : undefined }}
    >
      <div
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        role="group"
        aria-label={`${task.ref} ${task.title}`}
        aria-roledescription={draggable ? t('tasks.board.dnd.role') : undefined}
        tabIndex={0}
        onKeyDown={keyDown}
        className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
      >
        <CardFace task={task} menu={menu} onOpen={open} />
      </div>
    </li>
  );
}

export default memo(TaskCard);
