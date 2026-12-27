import { useState, type ReactNode } from 'react';
import { Badge, SidePanel, formatBytes } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { BUTTON } from '../ui';
import { binarySize, isRecord, plainText } from './gridModel';
import { decodeBase64, hexDump } from './hex';

/** Text longer than this, or with a line break, is shown as a block of its own. */
const BLOCK_LENGTH = 200;
const OPEN_DEPTH = 2;

function Scalar({ value }: { value: unknown }) {
  const { t } = useI18n();
  if (value === null || value === undefined) return <span className="text-subtle italic">{t('tree.nullValue')}</span>;
  if (typeof value === 'string') return <span className="font-mono text-xs break-words whitespace-pre-wrap">{JSON.stringify(value)}</span>;
  return <span className="font-mono text-xs">{String(value)}</span>;
}

/** An object or array as a tree: each level opens and closes with a button, the first two levels start open. */
function JsonNode({ name, value, depth }: { name: string; value: unknown; depth: number }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(depth < OPEN_DEPTH);
  const container = typeof value === 'object' && value !== null;
  if (!container) {
    return (
      <li className="flex flex-wrap gap-x-2 py-0.5">
        <span className="font-mono text-xs text-muted">{name}:</span>
        <Scalar value={value} />
      </li>
    );
  }
  const entries: [string, unknown][] = Array.isArray(value) ? value.map((v, i): [string, unknown] => [String(i), v]) : Object.entries(value);
  const brackets = Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`;
  return (
    <li className="py-0.5">
      <button
        type="button"
        aria-expanded={open}
        aria-label={t(open ? 'results.collapse' : 'results.expand', { name })}
        onClick={() => setOpen(o => !o)}
        className="inline-flex items-center gap-1.5 font-mono text-xs text-text rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span aria-hidden className="w-3 text-subtle">{open ? '▾' : '▸'}</span>
        <span className="text-muted">{name}:</span>
        <span className="text-subtle">{brackets}</span>
      </button>
      {open && (
        <ul className="ml-4 pl-2 border-l border-border">
          {entries.map(([key, child]) => <JsonNode key={key} name={key} value={child} depth={depth + 1} />)}
        </ul>
      )}
    </li>
  );
}

function Binary({ value }: { value: Record<string, unknown> }) {
  const { t, formatNumber } = useI18n();
  const [hex, setHex] = useState(false);
  const size = binarySize(value) ?? 0;
  const bytes = hex ? decodeBase64(String(value.$binary ?? '')) : undefined;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted tabular-nums">{formatBytes(size, formatNumber)}</span>
        <Badge variant="neutral">{t('results.binary')}</Badge>
        <button type="button" className={BUTTON} aria-pressed={hex} onClick={() => setHex(h => !h)}>{hex ? t('results.hideHex') : t('results.showHex')}</button>
      </div>
      {bytes && (
        <>
          <pre className="font-mono text-xs leading-5 text-text bg-control border border-border rounded-lg p-2 overflow-x-auto">{hexDump(bytes)}</pre>
          {bytes.length < size && <p className="text-xs text-subtle">{t('results.hexPartial', { count: bytes.length })}</p>}
        </>
      )}
    </div>
  );
}

/** One value of the row in full. */
function FieldValue({ value }: { value: unknown }) {
  const { t } = useI18n();
  if (value === null || value === undefined) return <span className="text-subtle italic">{t('tree.nullValue')}</span>;
  if (isRecord(value) && binarySize(value) !== undefined) return <Binary value={value} />;
  if (typeof value === 'object') {
    const name = Array.isArray(value) ? '[ ]' : '{ }';
    return <ul><JsonNode name={name} value={value} depth={0} /></ul>;
  }
  const text = plainText(value);
  if (typeof value === 'string' && text === '***') return <span className="text-subtle" title={t('results.masked')}>{text}</span>;
  if (typeof value === 'string' && (text.length > BLOCK_LENGTH || text.includes('\n'))) {
    return <pre className="font-mono text-xs text-text bg-control border border-border rounded-lg p-2 whitespace-pre-wrap break-words max-h-72 overflow-auto">{text}</pre>;
  }
  return <span className="text-sm text-text break-words whitespace-pre-wrap">{text}</span>;
}

export interface RecordPanelProps {
  open: boolean;
  onClose: () => void;
  columns: readonly string[];
  types: readonly (string | null)[];
  row: readonly unknown[] | undefined;
  /** The row's place among the rows now shown (filtered and sorted), from 1. */
  position: number;
  total: number;
  /** Moves to the previous (-1) or next (1) row; the caller changes the page when needed. */
  onMove: (delta: -1 | 1) => void;
  /** The Copy menu of the row. */
  copy?: ReactNode;
}

/** The selected row as a list of fields with their types and full values, with Previous and Next row and Copy. */
export default function RecordPanel({ open, onClose, columns, types, row, position, total, onMove, copy }: RecordPanelProps) {
  const { t } = useI18n();
  if (!open || !row) return null;
  return (
    <SidePanel
      open
      onClose={onClose}
      width="lg"
      title={t('results.recordTitle', { n: position })}
      actions={(
        <>
          {copy}
          <button type="button" className={BUTTON} disabled={position <= 1} onClick={() => onMove(-1)}>{t('results.previousRow')}</button>
          <button type="button" className={BUTTON} disabled={position >= total} onClick={() => onMove(1)}>{t('results.nextRow')}</button>
        </>
      )}
    >
      <dl className="space-y-3">
        {columns.map((name, i) => (
          <div key={i} className="min-w-0">
            <dt className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-xs font-medium text-heading break-all">{name}</span>
              {types[i] && <span className="text-[11px] text-subtle">{types[i]}</span>}
            </dt>
            <dd className="mt-0.5 min-w-0"><FieldValue value={row[i]} /></dd>
          </div>
        ))}
      </dl>
    </SidePanel>
  );
}
