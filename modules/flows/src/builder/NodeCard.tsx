import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { FlowNode, StepCatalogEntry } from '../types';
import { NODE_HEIGHT } from './autoLayout';
import { cardWidth, portFractions } from './ports';
import type { BuilderIssue } from './issues';

export interface CardData extends Record<string, unknown> {
  node: FlowNode;
  entry?: StepCatalogEntry;
  ports: string[];
  summary: string;
  issues: BuilderIssue[];
  unavailable: boolean;
  readOnly: boolean;
  /** The words the card shows, from the page's language. */
  /** A run's step status on this node (a read-only view of a run), and whether the node did not run. */
  status?: string;
  dimmed?: boolean;
  /** Debugging (spec 23.5): the marker that sets or clears a breakpoint before this step, and the step the run stands before. */
  debug?: { breakpoint: boolean; paused: boolean; toggle: (id: string) => void; label: string };
  texts: { unavailable: string; issues: (count: number) => string; target: string; status?: (status: string) => string };
}

const STATUS_STYLE: Record<string, string> = {
  completed: 'border-success ring-1 ring-success/40',
  failed: 'border-error ring-2 ring-error/40',
  waiting: 'border-warning ring-1 ring-warning/40',
  running: 'border-primary ring-2 ring-primary/40 animate-pulse',
  skipped: 'border-border border-dashed',
  cancelled: 'border-border border-dashed ring-1 ring-border',
  timed_out: 'border-warning border-dashed ring-1 ring-warning/40',
};

const portLabel = (port: string) => (port.startsWith('case:') ? port.slice(5) : port);

/** A step on the canvas: icon, name (or id), type, a one-line summary, an issue mark, one handle per port. */
export default function NodeCard({ data, selected }: NodeProps) {
  const { node, entry, ports, summary, issues, unavailable, texts, status, dimmed, debug } = data as CardData;
  const trigger = node.id === 'trigger' || entry?.group === 'trigger';
  const errors = issues.filter(i => i.severity === 'error').length;
  const width = cardWidth(ports.length);
  const fractions = portFractions(ports);
  const slot = Math.max(36, Math.min(width / Math.max(ports.length, 1), 84));
  return (
    <div
      data-testid={`node-${node.id}`}
      style={{ width, height: NODE_HEIGHT }}
      className={`flex flex-col overflow-visible rounded-xl border bg-popover text-text shadow-sm ${selected ? 'border-primary ring-2 ring-primary/40' : status ? STATUS_STYLE[status] ?? 'border-border' : errors > 0 ? 'border-error/70' : 'border-border'} ${unavailable ? 'opacity-60 border-dashed' : ''} ${dimmed ? 'opacity-40' : ''} ${debug?.paused ? 'ring-4 ring-warning/60' : ''}`}
      data-status={status}
      data-paused={debug?.paused ? 'true' : undefined}
    >
      {debug && !trigger && (
        <button
          type="button"
          aria-label={debug.label}
          aria-pressed={debug.breakpoint}
          title={debug.label}
          onClick={e => { e.stopPropagation(); debug.toggle(node.id); }}
          className={`nodrag absolute -left-2 -top-2 z-10 h-4 w-4 rounded-full border ${debug.breakpoint ? 'bg-error border-error' : 'bg-surface border-border hover:border-error'}`}
        />
      )}
      {!trigger && <Handle type="target" position={Position.Top} id="in" aria-label={texts.target} />}
      <div className="px-3 pt-2 pb-1.5 space-y-0.5">
        <div className="flex items-center gap-2 min-w-0">
          <span aria-hidden className="text-sm leading-none">{entry?.icon ?? (trigger ? '▶' : '◇')}</span>
          <span className="truncate text-sm font-medium text-heading">{node.name || node.id}</span>
          {status && <span className="ml-auto shrink-0 text-[10px] text-muted" data-testid={`status-${node.id}`}>{texts.status ? texts.status(status) : status}</span>}
          {issues.length > 0 && (
            <span
              role="img"
              aria-label={texts.issues(issues.length)}
              title={issues.map(i => i.message || i.code).join('\n')}
              className={`ml-auto shrink-0 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold ${errors > 0 ? 'bg-error text-on-primary' : 'bg-warning text-on-primary'}`}
            >
              !
            </span>
          )}
        </div>
        <div className="truncate text-[11px] text-subtle">{unavailable ? texts.unavailable : entry?.title ?? node.type}</div>
        <div className="truncate font-mono text-[11px] text-muted min-h-4">{summary}</div>
      </div>
      {ports.length > 0 && (
        <div className="relative mt-auto h-6 shrink-0 border-t border-border/60">
          {ports.map((port, i) => (
            <div key={port} className="absolute inset-y-0 text-center text-[10px]" style={{ left: `${fractions[i] * 100}%`, width: slot, transform: 'translateX(-50%)' }}>
              <span className={`block truncate px-0.5 pt-1 ${port === 'error' ? 'text-error' : 'text-muted'}`}>{portLabel(port)}</span>
              <Handle
                type="source"
                position={Position.Bottom}
                id={port}
                aria-label={portLabel(port)}
                style={{ left: '50%', ...(port === 'error' ? { background: 'var(--qcli-error)' } : {}) }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
