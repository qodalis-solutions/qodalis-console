import { useState, type ReactNode } from 'react';
import { useApi, useConfirm, useConsole, type ButtonGroupItem, type DropdownMenuItem } from '@qodalis/console-kit';
import { deleteFlow, disableFlow, enableFlow, errorCode, errorMessage, exportYaml } from './api';
import DuplicateDialog from './DuplicateDialog';
import { stateOf, type Abilities } from './flowsView';
import { useI18n } from './i18n';
import RunDialog from './RunDialog';
import type { FlowListItem } from './types';
import { downloadText } from './ui';

/** What the actions need of a flow (a list item, or the detail). */
export type ActionFlow = Pick<FlowListItem, 'id' | 'name' | 'title' | 'enabled' | 'publishedVersion' | 'hasDraftChanges' | 'origin' | 'missing' | 'canRun'>;

export interface FlowActionsOptions {
  can: Abilities;
  open: (to: string) => void;
  /** Reload what is shown after an action changed a flow. */
  refresh: () => void;
  /** After a delete (the detail goes back to the list). */
  afterDelete?: (flow: ActionFlow) => void;
  /** After a duplicate (the detail opens the copy). */
  afterDuplicate?: (copy: FlowListItem | undefined, name: string) => void;
  /** After a run started (default: open the flow's detail on that run). */
  afterRun?: (flow: ActionFlow, runId: string) => void;
}

/**
 * The actions of a flow, shared by the list and the detail so they behave the same: Run (the run dialog), Enable or
 * Disable, Duplicate, Export, Delete (with the active runs named), by permission and by where the flow comes from.
 * `actions(flow)` gives the button group and the overflow menu; `dialogs` goes anywhere in the page.
 */
export function useFlowActions({ can, open, refresh, afterDelete, afterDuplicate, afterRun }: FlowActionsOptions) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState<ActionFlow | null>(null);
  const [running, setRunning] = useState<ActionFlow | null>(null);

  /** Runs one flow's action: its failure is a notice, and the flow's buttons stay off meanwhile. */
  const act = async (flow: ActionFlow, work: () => Promise<void>) => {
    setBusy(flow.id);
    try {
      await work();
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggle = (flow: ActionFlow) => act(flow, async () => {
    if (flow.enabled) await disableFlow(api, flow.id);
    else await enableFlow(api, flow.id);
    notify(t(flow.enabled ? 'flows.disable.done' : 'flows.enable.done', { name: flow.name }), 'success');
    refresh();
  });

  const exportFlow = (flow: ActionFlow) => act(flow, async () => {
    const { yaml } = await exportYaml(api, { ids: [flow.id] });
    downloadText(`${flow.name}.flow.yaml`, yaml);
  });

  const remove = async (flow: ActionFlow) => {
    const ok = await confirm({
      title: t('flows.delete.title', { name: flow.name }),
      message: t('flows.delete.message'),
      confirmLabel: t('flows.delete.confirm'),
      cancelLabel: t('flows.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    await act(flow, async () => {
      try {
        await deleteFlow(api, flow.id);
      } catch (err) {
        if (errorCode(err) !== 'has_active_runs') throw err;
        // The server names the active runs; deleting anyway cancels them
        const forced = await confirm({
          title: t('flows.delete.activeTitle', { name: flow.name }),
          message: `${errorMessage(err)} ${t('flows.delete.activeMessage')}`,
          confirmLabel: t('flows.delete.force'),
          cancelLabel: t('flows.cancel'),
          tone: 'danger',
        });
        if (!forced) return;
        await deleteFlow(api, flow.id, true);
      }
      notify(t('flows.delete.done', { name: flow.name }), 'success');
      refresh();
      afterDelete?.(flow);
    });
  };

  /** `edit`: also an "Edit" button that opens the builder (the detail's header). */
  const actions = (flow: ActionFlow, { edit = false }: { edit?: boolean } = {}) => {
    const published = (flow.publishedVersion ?? 0) > 0;
    const state = stateOf(flow);
    const working = busy === flow.id;
    const items: ButtonGroupItem[] = [];
    if (edit && can.edit) {
      items.push({ key: 'edit', label: t('flows.action.edit'), ariaLabel: `${t('flows.action.edit')}: ${flow.name}`, onClick: e => { e.stopPropagation(); open(`/${encodeURIComponent(flow.id)}/edit`); } });
    }
    // `canRun` is the server's answer for this person (the flow's runners); an older server does not send it
    if (can.run && flow.canRun !== false) {
      // A flow never published can still be run as its draft by someone who may edit
      const runnable = published || can.edit;
      items.push({
        key: 'run',
        label: t('flows.action.run'),
        ariaLabel: `${t('flows.action.run')}: ${flow.name}`,
        disabled: !runnable || working,
        title: runnable ? undefined : t('flows.action.publishFirst'),
        onClick: e => { e.stopPropagation(); setRunning(flow); },
      });
    }
    if (can.publish) {
      const off = !published || state === 'missing';
      items.push({
        key: 'toggle',
        label: flow.enabled ? t('flows.action.disable') : t('flows.action.enable'),
        ariaLabel: `${flow.enabled ? t('flows.action.disable') : t('flows.action.enable')}: ${flow.name}`,
        disabled: off || working,
        title: !published ? t('flows.action.publishFirst') : state === 'missing' ? t('flows.action.missing') : undefined,
        onClick: e => { e.stopPropagation(); void toggle(flow); },
      });
    }
    const overflow: DropdownMenuItem[] = [];
    if (can.edit) overflow.push({ key: 'duplicate', label: t('flows.action.duplicate'), disabled: working, onSelect: () => setDuplicating(flow) });
    overflow.push({ key: 'export', label: t('flows.action.export'), disabled: working, onSelect: () => void exportFlow(flow) });
    // A flow a source defines cannot be deleted from here
    if (can.edit && flow.origin !== 'code') overflow.push({ key: 'delete', label: t('flows.action.delete'), tone: 'danger', disabled: working, onSelect: () => void remove(flow) });
    return { items, overflow };
  };

  const dialogs: ReactNode = (
    <>
      {running && (
        <RunDialog
          flow={running}
          canEdit={can.edit}
          onClose={() => setRunning(null)}
          onStarted={runId => {
            const flow = running;
            setRunning(null);
            notify(t('flows.run.started', { name: flow.name, runId }), 'success');
            refresh();
            if (afterRun) afterRun(flow, runId);
            else open(`/${encodeURIComponent(flow.id)}?run=${encodeURIComponent(runId)}`);
          }}
        />
      )}
      {duplicating && (
        <DuplicateDialog
          flow={duplicating}
          onClose={() => setDuplicating(null)}
          onDone={(copy, name) => {
            setDuplicating(null);
            notify(t('flows.duplicate.done', { name }), 'success');
            refresh();
            afterDuplicate?.(copy, name);
          }}
        />
      )}
      {dialog}
    </>
  );

  return { actions, dialogs };
}
