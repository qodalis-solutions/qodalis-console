import { useState } from 'react';
import { Badge, MonoPanel, Spinner } from '@qodalis/console-kit';
import type { DataExplorerPlan, DataExplorerPlanNode } from '../api';
import { useI18n } from '../i18n';
import type { PlanState } from '../run/useRun';
import { BUTTON } from '../ui';
import { costliestNode } from './plan';

function PlanNode({ node, costliest }: { node: DataExplorerPlanNode; costliest: DataExplorerPlanNode | undefined }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const facts = [
    node.detail,
    node.cost !== undefined ? t('editor.planCost', { cost: node.cost }) : undefined,
    node.rows !== undefined ? t('editor.planRows', { rows: node.rows }) : undefined,
  ].filter(Boolean);
  const properties = node.properties ?? [];
  return (
    <li>
      <div className="font-mono text-xs text-text flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <span className="font-medium">{node.label}</span>
        {facts.length > 0 && <span className="text-muted"> · {facts.join(' · ')}</span>}
        {node === costliest && <Badge variant="warning">{t('results.planCostliest')}</Badge>}
        {properties.length > 0 && (
          <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="text-accent hover:underline font-sans">
            {t('results.planProperties')}
          </button>
        )}
      </div>
      {open && (
        <dl className="ml-4 my-1 font-mono text-xs grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          {properties.map((p, i) => (
            <div key={i} className="contents">
              <dt className="text-subtle">{p.name}</dt>
              <dd className="text-text break-words">{p.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {node.children.length > 0 && (
        <ul className="ml-4 pl-2 border-l border-border">
          {node.children.map((child, i) => <PlanNode key={i} node={child} costliest={costliest} />)}
        </ul>
      )}
    </li>
  );
}

const rawLines = (raw: unknown): string[] => {
  if (typeof raw === 'string') return raw.split('\n');
  try {
    return (JSON.stringify(raw, null, 2) ?? String(raw)).split('\n');
  } catch {
    return [String(raw)];
  }
};

function Plan({ plan }: { plan: DataExplorerPlan }) {
  const { t } = useI18n();
  const [raw, setRaw] = useState(false);
  const tree = plan.format === 'tree' ? plan.plan : undefined;
  const costliest = tree ? costliestNode(tree) : undefined;
  return (
    <div className="space-y-2 min-w-0">
      {plan.format === 'tree' && (
        <button type="button" aria-pressed={raw} onClick={() => setRaw(r => !r)} className={BUTTON}>{t('results.planRaw')}</button>
      )}
      {plan.format === 'text' ? (
        <MonoPanel lines={(plan.text ?? '').split('\n')} maxLines={20000} />
      ) : raw ? (
        <MonoPanel lines={rawLines(plan.raw)} maxLines={20000} />
      ) : tree ? (
        // A nested list, not an ARIA tree: nothing here moves with the arrow keys, so it must not promise to
        <ul aria-label={t('results.planTreeLabel')} className="overflow-auto">
          <PlanNode node={tree} costliest={costliest} />
        </ul>
      ) : (
        <p className="text-sm text-muted">{t('results.planEmpty')}</p>
      )}
    </div>
  );
}

export interface PlanViewProps {
  plan: PlanState;
  onHide: () => void;
}

/** The plan of Explain: loading, the failure or refusal, a tree (cost and rows per node, the costliest marked, a Raw toggle) or text. */
export default function PlanView({ plan, onHide }: PlanViewProps) {
  const { t } = useI18n();
  return (
    <section aria-label={t('editor.planTitle')} className="p-3 space-y-2 min-w-0 overflow-auto h-full">
      {plan.status === 'loading' ? (
        <div role="status" className="flex items-center gap-2 text-xs text-muted"><Spinner size={12} />{t('editor.planLoading')}</div>
      ) : (
        <>
          <div className="flex justify-end">
            <button type="button" onClick={onHide} className={BUTTON}>{t('editor.planHide')}</button>
          </div>
          {plan.status === 'failed' ? (
            <div role="alert" className="text-xs text-error space-y-1">
              <p className="font-medium">{t('editor.planFailed')}</p>
              {plan.message && <p className="font-mono text-text break-words whitespace-pre-wrap">{plan.message}</p>}
            </div>
          ) : (
            <Plan plan={plan.plan} />
          )}
        </>
      )}
    </section>
  );
}
