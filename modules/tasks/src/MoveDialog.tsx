import { useState } from 'react';
import { Modal, Select } from '@qodalis/console-kit';
import { placeIndex, type ColumnState } from './boardModel';
import { useI18n } from './i18n';
import { StatusDot } from './parts';
import { BUTTON, PRIMARY_BUTTON } from './ui';
import type { Task } from './types';

/**
 * "Move to…": status and position of a card in a dialog, the way to move a card without dragging it (keyboard, screen
 * reader, switch device). Only the tasks loaded in the column can be named as the neighbour; "Top" and "Bottom" always work.
 */
export default function MoveDialog({ task, columns, onClose, onMove }: { task: Task; columns: ColumnState[]; onClose: () => void; onMove: (statusId: string, index: number) => void }) {
  const { t } = useI18n();
  const currentIndex = (items: readonly Task[]) => {
    const index = items.findIndex(i => i.id === task.id);
    const rest = items.filter(i => i.id !== task.id);
    return index <= 0 ? 'top' : index >= rest.length ? 'bottom' : `after:${items[index - 1].id}`;
  };
  const [status, setStatus] = useState(task.status.id);
  const [position, setPosition] = useState(() => currentIndex(columns.find(c => c.id === task.status.id)?.items ?? []));
  const column = columns.find(c => c.id === status);
  const items = column?.items ?? [];
  // The place it has now, when the status did not change; the bottom of another status
  const changeStatus = (next: string) => {
    setStatus(next);
    setPosition(next === task.status.id ? currentIndex(columns.find(c => c.id === next)?.items ?? []) : 'bottom');
  };
  const others = items.filter(i => i.id !== task.id);
  const positions = [
    { value: 'top', label: t('tasks.move.top') },
    ...others.map(i => ({ value: `after:${i.id}`, label: t('tasks.move.after', { ref: i.ref, title: i.title }) })),
    { value: 'bottom', label: t('tasks.move.bottom') },
  ];
  const unchanged = status === task.status.id && placeIndex(items, task.id, position) === items.findIndex(i => i.id === task.id);
  return (
    <Modal
      open
      onClose={onClose}
      title={t('tasks.move.title', { ref: task.ref })}
      description={task.title}
      actions={(
        <>
          <button type="button" className={BUTTON} onClick={onClose}>{t('tasks.cancel')}</button>
          <button type="button" className={PRIMARY_BUTTON} disabled={unchanged} onClick={() => { onMove(status, placeIndex(items, task.id, position)); onClose(); }}>{t('tasks.move.confirm')}</button>
        </>
      )}
    >
      <div className="space-y-3">
        <div className="space-y-1 text-xs text-muted">
          <label htmlFor="move-status">{t('tasks.field.status')}</label>
          <Select<string>
            id="move-status"
            size="md"
            width="full"
            label={t('tasks.field.status')}
            value={status}
            onChange={changeStatus}
            options={columns.map(c => ({ value: c.id, label: c.name, icon: <StatusDot color={c.color} /> }))}
          />
        </div>
        <div className="space-y-1 text-xs text-muted">
          <label htmlFor="move-position">{t('tasks.move.position')}</label>
          <Select<string> id="move-position" size="md" width="full" label={t('tasks.move.position')} value={position} onChange={setPosition} options={positions} />
        </div>
      </div>
    </Modal>
  );
}
