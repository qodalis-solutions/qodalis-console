import { useState } from 'react';
import { OutputBlocks } from '@qodalis/console-kit';
import ApprovalCard from './ApprovalCard';
import type { ToolItem } from './conversation';
import type { Decision } from './useConversation';
import { useI18n } from './i18n';

const STATE_CLASS: Record<ToolItem['state'], string> = { running: 'text-info', done: 'text-success', error: 'text-error', waiting: 'text-warning' };

/** A call the assistant made: a collapsed row (title and state) that opens to the arguments and the result; a waiting call shows its approval card below. */
export default function ToolRow({ item, onDecide }: { item: ToolItem; onDecide?(decision: Decision): Promise<unknown> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <div className="rounded-lg border border-border bg-surface text-xs">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left">
          <span aria-hidden>{open ? '▾' : '▸'}</span>
          <span className="min-w-0 flex-1 truncate text-text">{item.title}</span>
          <span className={`shrink-0 ${STATE_CLASS[item.state]}`}>{t(`tool.${item.state}`)}</span>
        </button>
        {open && (
          <div className="space-y-2 border-t border-border px-2.5 py-2">
            <div>
              <p className="text-muted">{t('tool.arguments')}</p>
              <pre className="overflow-x-auto rounded bg-control p-2 font-mono">{JSON.stringify(item.args, null, 2)}</pre>
            </div>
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
      {item.state === 'waiting' && item.approval && onDecide && <ApprovalCard key={item.approval.id} item={item} onDecide={onDecide} />}
    </div>
  );
}
