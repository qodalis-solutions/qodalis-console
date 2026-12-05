import { useState } from 'react';
import { Modal, errorText, useConfirm } from '@qodalis/console-kit';
import { containerAction, removeContainer, type Container } from './api';
import { useApi, useDocker } from './DockerContext';
import { useI18n, type MessageKey } from './i18n';
import { bulkRules, type BulkAction, type Why } from './rules';
import { BUTTON } from './ui';

const ACTIONS: BulkAction[] = ['start', 'stop', 'restart', 'remove'];

interface Outcome {
  id: string;
  name: string;
  status: 'ok' | 'error' | 'skipped';
  text?: string;
}

/**
 * The bar above the containers table while some are selected: Start, Stop and Restart (`docker:manage`), Remove
 * (`docker:admin`). One confirmation for the batch, then the action runs per container and the result of each is listed.
 */
export default function BulkBar({ selected, onClear, onDone }: { selected: Container[]; onClear: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const { confirm, dialog } = useConfirm();
  const [results, setResults] = useState<{ action: BulkAction; outcomes: Outcome[] } | null>(null);
  const rules = bulkRules(selected, { manage: can.manage, admin: can.admin });
  const why = (w: Why) => t(w.key as MessageKey, w.params);
  const label = (a: BulkAction) => t(`docker.action.${a}`);

  const run = async (action: BulkAction) => {
    const rule = rules[action];
    const outcomes: Outcome[] = rule.skipped.map(s => ({ id: s.container.id, name: s.container.name, status: 'skipped', text: why(s.why) }));
    for (const c of rule.applicable) {
      try {
        if (action === 'remove') {
          const live = c.state === 'running' || c.state === 'paused' || c.state === 'restarting';
          await removeContainer(api, c.id, host, { force: live });
        } else {
          await containerAction(api, c.id, action, host);
        }
        outcomes.push({ id: c.id, name: c.name, status: 'ok' });
      } catch (e) {
        outcomes.push({ id: c.id, name: c.name, status: 'error', text: errorText(e) });
      }
    }
    setResults({ action, outcomes });
    onClear();
    onDone();
  };

  const ask = (action: BulkAction) => {
    const rule = rules[action];
    void confirm({
      title: t('docker.bulk.confirmTitle', { action: label(action), count: rule.applicable.length }),
      message: (
        <div className="space-y-2 text-sm">
          <p>{t('docker.bulk.confirmApplies', { names: rule.applicable.map(c => c.name).join(', ') })}</p>
          {rule.skipped.length > 0 && <p className="text-muted">{t('docker.bulk.confirmSkips', { names: rule.skipped.map(s => s.container.name).join(', ') })}</p>}
          {action === 'remove' && <p>{t('docker.removeContainerMessage')}</p>}
        </div>
      ),
      confirmLabel: label(action),
      tone: action === 'remove' ? 'danger' : 'default',
      onConfirm: () => run(action),
    });
  };

  const visible = ACTIONS.filter(a => rules[a].visible);
  if (selected.length === 0 && !results) return null;
  return (
    <>
      {selected.length > 0 && (
        <div role="toolbar" aria-label={t('docker.bulk.label')} className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg bg-control border border-border">
          <span className="text-xs text-heading font-medium">{t('docker.bulk.selected', { count: selected.length })}</span>
          {visible.map(action => (
            <button
              key={action}
              type="button"
              className={BUTTON}
              disabled={!rules[action].enabled}
              title={rules[action].enabled ? undefined : rules[action].skipped[0] ? why(rules[action].skipped[0].why) : undefined}
              onClick={() => ask(action)}
            >
              {label(action)}
            </button>
          ))}
          <button type="button" className={`${BUTTON} ml-auto`} onClick={onClear}>{t('docker.bulk.clear')}</button>
        </div>
      )}
      {dialog}
      <Modal
        open={results !== null}
        onClose={() => setResults(null)}
        title={results ? `${t('docker.bulk.results')}: ${label(results.action)}` : ''}
        actions={<button type="button" className={BUTTON} onClick={() => setResults(null)}>{t('docker.bulk.close')}</button>}
      >
        <ul className="space-y-1.5 text-sm">
          {results?.outcomes.map(o => (
            <li key={o.id} className="flex flex-wrap gap-x-2">
              <span className="font-medium text-heading break-all">{o.name}</span>
              <span className={o.status === 'error' ? 'text-error break-words' : o.status === 'ok' ? 'text-success' : 'text-muted'}>
                {o.status === 'ok' ? t('docker.bulk.resultOk') : o.status === 'skipped' ? t('docker.bulk.skippedReason', { reason: o.text ?? '' }) : o.text}
              </span>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}
