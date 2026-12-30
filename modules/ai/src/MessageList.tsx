import { useEffect, useRef, useState } from 'react';
import { Markdown, useConsole } from '@qodalis/console-kit';
import ToolRow from './ToolRow';
import type { Capabilities } from './api';
import type { ConversationView, ViewItem } from './conversation';
import type { Decision } from './useConversation';
import type { Approval } from './api';
import { useI18n } from './i18n';

function Reasoning({ text }: { text: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="text-xs">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="text-muted hover:text-text">
        <span aria-hidden>{open ? '▾' : '▸'}</span> {t('reasoning')}
      </button>
      {open && <p className="mt-1 whitespace-pre-wrap border-l-2 border-border pl-2 text-muted">{text}</p>}
    </div>
  );
}

/**
 * The conversation: the person's messages, the assistant's as Markdown (a link to a Console page opens in the page behind
 * the panel), calls as rows and approvals as cards. Without `onDecide` (a transcript) nobody decides here.
 */
export default function MessageList({ view, capabilities, onDecide }: { view: ConversationView; capabilities?: Capabilities; onDecide?(approval: Approval, decision: Decision): Promise<unknown> }) {
  const context = useConsole();
  const { t } = useI18n();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [view.items]);

  const render = (item: ViewItem, i: number) => {
    if (item.kind === 'user') {
      return (
        <div key={i} className="ml-8 rounded-lg bg-primary/10 px-3 py-2 text-sm text-text whitespace-pre-wrap break-words">
          {item.text}
          {item.files && item.files.length > 0 && <p className="mt-1 text-xs text-muted">{t('attached', { files: item.files.join(', ') })}</p>}
        </div>
      );
    }
    if (item.kind === 'assistant') {
      return (
        <div key={item.id} className="space-y-1">
          {capabilities?.reasoning && item.reasoning && <Reasoning text={item.reasoning} />}
          {item.text && <Markdown onNavigate={route => context.openRoute?.(route)} hrefFor={context.hrefFor}>{item.text}</Markdown>}
        </div>
      );
    }
    const approval = item.approval;
    return <ToolRow key={item.callId} item={item} onDecide={onDecide && approval ? decision => onDecide(approval, decision) : undefined} />;
  };

  return (
    <div className="space-y-3 p-3" aria-live="polite" aria-label={t('conversation')}>
      {view.items.map(render)}
      <div ref={end} />
    </div>
  );
}
