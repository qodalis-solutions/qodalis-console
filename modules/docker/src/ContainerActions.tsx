import { useCallback, type ReactNode } from 'react';
import type { ButtonGroupItem, DropdownMenuItem } from '@qodalis/console-kit';
import { useConfirm } from '@qodalis/console-kit';
import { containerAction, removeContainer, type Container, type ContainerAction } from './api';
import { useAction, useApi, useDocker } from './DockerContext';
import { containerActions } from './format';
import { useI18n } from './i18n';

/**
 * The actions of a container for the viewer: start/stop/restart (`docker:manage`), pause/unpause/kill (manage), remove
 * (`docker:admin`), none on a protected container (the server would answer 409) and none in read-only mode. Kill and
 * remove ask first. `onDone` runs after a change (to refresh).
 */
export function useContainerActions(onDone: () => void) {
  const { t } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const { confirm, dialog } = useConfirm();
  const { busy, run } = useAction();

  const act = useCallback(
    async (c: Container, action: ContainerAction) => {
      if (await run(`${c.id}:${action}`, () => containerAction(api, c.id, action, host), t('docker.actionDone', { action: t(`docker.action.${action}`), name: c.name }))) onDone();
    },
    [api, host, run, t, onDone],
  );

  const remove = useCallback(
    (c: Container) => {
      const live = c.state === 'running' || c.state === 'paused' || c.state === 'restarting';
      void confirm({
        title: t('docker.removeContainerTitle', { name: c.name }),
        message: live ? t('docker.removeRunningMessage') : t('docker.removeContainerMessage'),
        confirmLabel: t('docker.action.remove'),
        tone: 'danger',
        onConfirm: async () => {
          if (await run(`${c.id}:remove`, () => removeContainer(api, c.id, host, { force: live }), t('docker.removed', { name: c.name }))) onDone();
        },
      });
    },
    [api, host, confirm, run, t, onDone],
  );

  const kill = useCallback(
    (c: Container) => {
      void confirm({
        title: t('docker.killTitle', { name: c.name }),
        message: t('docker.killMessage'),
        confirmLabel: t('docker.action.kill'),
        tone: 'danger',
        onConfirm: async () => {
          await act(c, 'kill');
        },
      });
    },
    [confirm, act, t],
  );

  const controls = useCallback(
    (c: Container): { items: ButtonGroupItem[]; overflow: DropdownMenuItem[] } => {
      const items: ButtonGroupItem[] = [];
      const overflow: DropdownMenuItem[] = [];
      if (c.protected) return { items, overflow };
      const allowed = containerActions(c);
      const label = (a: ContainerAction | 'remove') => t(`docker.action.${a}`);
      const button = (a: ContainerAction, tone?: ButtonGroupItem['tone']): ButtonGroupItem => ({
        key: a,
        label: label(a),
        ariaLabel: `${label(a)} ${c.name}`,
        tone,
        loading: busy === `${c.id}:${a}`,
        disabled: busy !== null,
        onClick: e => {
          e.stopPropagation();
          void act(c, a);
        },
      });
      if (can.manage) {
        if (allowed.start) items.push(button('start', 'success'));
        if (allowed.stop) items.push(button('stop'));
        if (allowed.restart) items.push(button('restart'));
        if (allowed.pause) overflow.push({ key: 'pause', label: label('pause'), onSelect: () => void act(c, 'pause') });
        if (allowed.unpause) overflow.push({ key: 'unpause', label: label('unpause'), onSelect: () => void act(c, 'unpause') });
        if (allowed.kill) overflow.push({ key: 'kill', label: label('kill'), tone: 'danger', onSelect: () => kill(c) });
      }
      if (can.admin) overflow.push({ key: 'remove', label: label('remove'), tone: 'danger', onSelect: () => remove(c) });
      return { items, overflow };
    },
    [can.manage, can.admin, busy, act, kill, remove, t],
  );

  return { controls, dialog: dialog as ReactNode, busy };
}
