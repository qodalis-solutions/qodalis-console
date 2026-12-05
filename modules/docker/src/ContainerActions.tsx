import { useCallback, type ReactNode } from 'react';
import type { ButtonGroupItem, DropdownMenuItem } from '@qodalis/console-kit';
import { useConfirm } from '@qodalis/console-kit';
import { containerAction, removeContainer, type Container, type ContainerAction } from './api';
import { useAction, useApi, useDocker, type Go } from './DockerContext';
import { useI18n, type MessageKey } from './i18n';
import { containerRules, type ActionRule } from './rules';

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
    (c: Container, nav?: Go): { items: ButtonGroupItem[]; overflow: DropdownMenuItem[] } => {
      const items: ButtonGroupItem[] = [];
      const overflow: DropdownMenuItem[] = [];
      const rules = containerRules(c, { manage: can.manage, admin: can.admin, exec: can.exec });
      const label = (a: ContainerAction | 'remove') => t(`docker.action.${a}`);
      /** The reason a rule disables its action, as the tooltip. */
      const why = (rule: ActionRule) => (rule.enabled || !rule.why ? undefined : t(rule.why.key as MessageKey, rule.why.params));
      const live = c.state === 'running' || c.state === 'paused' || c.state === 'restarting';
      const button = (a: ContainerAction, rule: ActionRule, tone?: ButtonGroupItem['tone']): ButtonGroupItem => ({
        key: a,
        label: label(a),
        ariaLabel: `${label(a)} ${c.name}`,
        tone,
        loading: busy === `${c.id}:${a}`,
        disabled: busy !== null || !rule.enabled,
        title: why(rule),
        onClick: e => {
          e.stopPropagation();
          void act(c, a);
        },
      });
      const menu = (key: string, text: string, rule: ActionRule, onSelect: () => void, tone?: DropdownMenuItem['tone']): DropdownMenuItem => ({
        key, label: text, tone, disabled: !rule.enabled, title: why(rule), onSelect,
      });
      if (rules.start.visible) {
        if (!live) items.push(button('start', rules.start, 'success'));
        else items.push(button('stop', rules.stop), button('restart', rules.restart));
      }
      if (nav) {
        if (rules.edit.visible) overflow.push(menu('edit', t('docker.form.edit'), rules.edit, () => nav({ container: c.id, form: 'edit', view: undefined })));
        if (rules.duplicate.visible) overflow.push(menu('duplicate', t('docker.form.duplicate'), rules.duplicate, () => nav({ container: c.id, form: 'duplicate', view: undefined })));
        overflow.push(menu('logs', t('docker.view.logs'), rules.logs, () => nav({ container: c.id, view: 'logs', form: undefined })));
        if (rules.terminal.visible) overflow.push(menu('terminal', t('docker.view.terminal'), c.protected ? { ...rules.terminal, enabled: false, why: { key: 'docker.why.protected' } } : rules.terminal, () => nav({ container: c.id, view: 'terminal', form: undefined })));
      }
      if (rules.pause.visible) {
        if (c.state === 'paused') overflow.push(menu('unpause', label('unpause'), rules.unpause, () => void act(c, 'unpause')));
        else overflow.push(menu('pause', label('pause'), rules.pause, () => void act(c, 'pause')));
        overflow.push(menu('kill', label('kill'), rules.kill, () => kill(c), 'danger'));
      }
      if (rules.remove.visible) overflow.push(menu('remove', label('remove'), rules.remove, () => remove(c), 'danger'));
      return { items, overflow };
    },
    [can.manage, can.admin, can.exec, busy, act, kill, remove, t],
  );

  return { controls, dialog: dialog as ReactNode, busy };
}
