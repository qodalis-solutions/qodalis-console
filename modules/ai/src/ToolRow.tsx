import { useState } from 'react';
import { OutputBlocks } from '@qodalis/console-kit';
import ApprovalCard from './ApprovalCard';
import ArgsList from './ArgsList';
import { CheckIcon, ChevronIcon, CrossIcon, PauseIcon, SpinnerIcon } from './icons';
import type { ToolItem } from './conversation';
import type { Decision } from './useConversation';
import { useI18n } from './i18n';

const STATE_CLASS: Record<ToolItem['state'], string> = { running: 'text-info', done: 'text-success', error: 'text-error', waiting: 'text-warning' };
const STATE_ICON: Record<ToolItem['state'], () => React.ReactNode> = {
  running: () => <SpinnerIcon width={14} height={14} />,
  done: () => <CheckIcon width={14} height={14} />,
  error: () => <CrossIcon width={14} height={14} />,
  waiting: () => <PauseIcon width={14} height={14} />,
};

/**
 * A call the assistant made: a collapsed row (the tool's name, an icon and the state) that opens to what the tool does, the
 * arguments and the result. A call that waits for the person's decision is the approval card alone; without `onDecide`
 * (a transcript) nobody decides, so it stays a row.
 */
export default function ToolRow({ item, onDecide }: { item: ToolItem; onDecide?(decision: Decision): Promise<unknown> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (item.state === 'waiting' && item.approval && onDecide) return <ApprovalCard key={item.approval.id} item={item} onDecide={onDecide} />;
  const hasArgs = item.args !== null && typeof item.args === 'object' && Object.keys(item.args as object).length > 0;
  return (
    <div className="rounded-lg border border-border bg-surface text-xs">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <span aria-hidden className={`shrink-0 ${STATE_CLASS[item.state]}`}>{STATE_ICON[item.state]()}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-text">{item.name}</span>
        <span className={`shrink-0 ${STATE_CLASS[item.state]}`}>{t(`tool.${item.state}`)}</span>
        <ChevronIcon open={open} width={12} height={12} className="shrink-0 text-muted" />
      </button>
      {open && (
        <div className="space-y-2 border-t border-border px-2.5 py-2">
          {item.title && item.title !== item.name && <p className="text-muted">{item.title}</p>}
          {hasArgs && (
            <div>
              <p className="mb-1 text-muted">{t('tool.arguments')}</p>
              <ArgsList args={item.args} />
            </div>
          )}
          {item.result && (
            <div>
              <p className="text-muted">{t('tool.result')}</p>
              {item.result.blocks && item.result.blocks.length > 0 ? (
                <OutputBlocks blocks={item.result.blocks} />
              ) : (
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-control p-2 font-mono">{item.result.text}</pre>
              )}
              {item.result.truncated && <p className="mt-1 text-subtle">{t('tool.truncated')}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
