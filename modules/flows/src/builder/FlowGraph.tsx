import { Suspense, lazy, useMemo } from 'react';
import { SkeletonText } from '@qodalis/console-kit';
import { useStepCatalog } from '../catalog';
import { useI18n } from '../i18n';
import type { FlowDefinition } from '../types';
import { ensurePositions } from './autoLayout';
import { portsOf } from './definition';

const Canvas = lazy(() => import('./Canvas'));
const NO_ISSUES = new Map();
const noop = () => {};

/**
 * A definition drawn read-only (overview, versions, run detail), optionally coloured by a run: the status of each node
 * that ran and the edges taken. A definition without positions is laid out.
 */
export default function FlowGraph({ definition, selectedId = null, focus, nodeStatus, takenEdges, onNodeClick, className }: {
  definition: FlowDefinition;
  selectedId?: string | null;
  focus?: { id: string; tick: number } | null;
  nodeStatus?: Record<string, string>;
  takenEdges?: Set<string>;
  onNodeClick?: (id: string) => void;
  className?: string;
}) {
  const { t } = useI18n();
  const { steps } = useStepCatalog();
  const laid = useMemo(() => ensurePositions(definition, steps ? { ports: n => portsOf(n, steps) } : {}), [definition, steps]);
  const texts = useMemo(() => ({
    unavailable: t('flows.builder.node.unavailable'),
    issues: (count: number) => t('flows.builder.node.issues', { count }),
    target: t('flows.builder.node.input'),
    label: t('flows.builder.canvas'),
    status: (status: string) => t(`flows.step.status.${status}` as Parameters<typeof t>[0]),
  }), [t]);
  if (!steps) return <SkeletonText lines={6} label={t('flows.loading')} />;
  return (
    <Suspense fallback={<SkeletonText lines={6} label={t('flows.loading')} />}>
      <Canvas
        definition={laid}
        catalog={steps}
        selectedId={selectedId}
        issues={NO_ISSUES}
        readOnly
        fit="all"
        focus={focus}
        texts={texts}
        nodeStatus={nodeStatus}
        takenEdges={takenEdges}
        onNodeClick={onNodeClick}
        className={className}
        onSelect={noop}
        onMove={noop}
        onConnect={noop}
        onDeleteNodes={noop}
        onDeleteEdges={noop}
      />
    </Suspense>
  );
}
