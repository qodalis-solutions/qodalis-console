import { useState } from 'react';
import { Badge, Switch, useApi, useConfirm, useConsole } from '@qodalis/console-kit';
import { deleteAction, setActionEnabled, type Automation } from './actionsApi';
import { deleteFlow, setFlowEnabled } from './flowsApi';
import RecipeDialog from './RecipeDialog';
import FlowEditorDialog, { useFlowEditorAvailable } from './FlowEditorDialog';
import { useErrorText } from './errors';
import { flowEditorLink, goTo, runState } from './flowsView';
import { useI18n } from './i18n';
import { ListTable, NameCell, RelTime } from './layout';
import { ACTIONS_COL, RowActions } from './ui';
import { getAction } from './actionsApi';
import type { RecipeEdit } from './RecipeDialog';

/** "When <when> → <then>": one automation as the sentence the Flows tab and the form editor show. */
export function useSentence() {
  const { t } = useI18n();
  return (a: Automation) => t('site.automations.sentence', { when: a.when.label, then: a.then.text });
}

/**
 * The things a site does as a table of sentences, each with an on/off switch, the count of the last 7 days, the last run and its state (a failed one says why and links to the run), Edit and Remove.
 * Used by Site → Flows and, for one form, by the form editor. `onChanged` runs after a switch, an edit or a removal.
 */
export default function AutomationsTable({ siteId, rows, canEdit, canPublish, compact = false, empty, onChanged }: { siteId: string; rows: Automation[]; canEdit: boolean; canPublish: boolean; compact?: boolean; empty: React.ReactNode; onChanged: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const errorText = useErrorText();
  const sentence = useSentence();
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ row: Automation; edit: RecipeEdit } | null>(null);

  const toggle = async (a: Automation, on: boolean) => {
    setBusy(a.id);
    try {
      if (a.kind === 'action' && a.when.actionId) await setActionEnabled(api, siteId, a.when.actionId, on);
      else await setFlowEnabled(api, a.flow.id, on);
      onChanged();
    } catch (err) {
      notify(`${t('site.flows.toggleFailed')}: ${errorText(err)}`, 'error');
    } finally {
      setBusy(null);
    }
  };
  const embeddable = useFlowEditorAvailable();
  const [framed, setFramed] = useState<string | null>(null);
  const openFlow = (a: Automation) => (embeddable ? setFramed(a.flow.id) : goTo(flowEditorLink(window.location.pathname, a.flow.id)));
  const edit = async (a: Automation) => {
    if (a.editable === 'recipe' && a.kind === 'action' && a.when.actionId && a.recipe) {
      try {
        const action = await getAction(api, siteId, a.when.actionId);
        setEditing({ row: a, edit: { actionId: a.when.actionId, recipeId: a.recipe.id, params: a.recipe.params, confirm: action.confirm, success: action.success } });
        return;
      } catch (err) {
        notify(errorText(err), 'error');
        return;
      }
    }
    openFlow(a);
  };
  const remove = (a: Automation) =>
    void confirm({
      title: t('site.automations.removeTitle'),
      message: <>{sentence(a)}<br />{a.usedBy.length > 0 ? t('site.automations.removeUsed', { count: a.usedBy.length }) : t('site.automations.removeMessage')}</>,
      confirmLabel: t('site.scripts.remove'),
      tone: 'danger',
      onConfirm: async () => {
        if (a.kind === 'action' && a.when.actionId) await deleteAction(api, siteId, a.when.actionId, !!a.recipe);
        else await deleteFlow(api, a.flow.id);
        notify(t('site.automations.removed'), 'success');
        onChanged();
      },
    });

  return (
    <>
      <ListTable
        data={rows}
        keyExtractor={a => a.id}
        emptyMessage={empty}
        columns={[
          {
            key: 'sentence',
            header: t('site.automations.what'),
            render: a => (
              <NameCell meta={<><span>{t('site.automations.last7', { count: a.stats.last7Days })}</span></>}>
                <span className="text-sm text-heading" data-testid="automation-sentence">{sentence(a)}</span>
              </NameCell>
            ),
          },
          {
            key: 'enabled',
            header: t('site.flows.colEnabled'),
            render: a => <Switch checked={a.enabled} disabled={!canPublish || busy === a.id} onChange={on => void toggle(a, on)} aria-label={t('site.automations.switchFor', { what: sentence(a) })} label={<span className="sr-only">{t('site.automations.switchFor', { what: sentence(a) })}</span>} />,
          },
          ...(compact ? [] : [
            { key: 'count', header: t('site.automations.count'), className: 'hidden md:table-cell', render: (a: Automation) => <span className="text-sm text-muted">{a.stats.last7Days}</span> },
            {
              key: 'last',
              header: t('site.flows.colLastRun'),
              className: 'hidden md:table-cell',
              render: (a: Automation) => {
                const run = a.stats.lastRun;
                if (!run) return <span className="text-xs text-muted">{t('site.flows.neverRun')}</span>;
                const state = runState(run.status);
                return (
                  <div className="space-y-0.5">
                    <span className="inline-flex items-center gap-2"><Badge variant={state.tone} dot>{t(state.key)}</Badge>{(run.startedAt ?? a.stats.lastAt) && <RelTime iso={(run.startedAt ?? a.stats.lastAt)!} />}</span>
                    {run.status === 'failed' && (
                      <p className="text-xs text-error">{run.error ?? ''} <button type="button" className="text-primary underline" onClick={() => goTo(flowEditorLink(window.location.pathname, a.flow.id).replace(/\/edit$/, `/runs/${encodeURIComponent(run.id)}`))}>{t('site.actions.seeRun')}</button></p>
                    )}
                  </div>
                );
              },
            },
          ]),
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: a => (
              <RowActions
                label={t('site.automations.actionsFor', { what: sentence(a) })}
                items={canEdit ? [{ key: 'edit', label: t('site.actions.editShort'), onClick: () => void edit(a) }] : [{ key: 'open', label: t('site.flows.open'), onClick: () => openFlow(a) }]}
                overflow={[
                  ...(canEdit && a.editable === 'recipe' ? [{ key: 'flow', label: t('site.actions.openFlow'), onSelect: () => openFlow(a) }] : []),
                  ...(canEdit ? [{ key: 'remove', label: t('site.scripts.remove'), tone: 'danger' as const, onSelect: () => remove(a) }] : []),
                ]}
              />
            ),
          },
        ]}
      />
      {editing && (
        <RecipeDialog
          siteId={siteId}
          target={editing.row.kind === 'form' ? { kind: 'form', formId: editing.row.when.formId ?? '' } : { kind: 'button', pageId: editing.row.usedBy[0]?.pageId ?? '', blockId: editing.row.usedBy[0]?.blockId ?? '', field: '' }}
          edit={editing.edit}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            notify(t('site.automations.saved'), 'success');
            onChanged();
          }}
        />
      )}
      {framed && <FlowEditorDialog route={`/x/flows/${encodeURIComponent(framed)}/edit`} onSaved={() => onChanged()} onClose={() => { setFramed(null); onChanged(); }} />}
      {dialog}
    </>
  );
}
