import { useEffect, useId, useRef, useState } from 'react';
import { Markdown, useConsole } from '@qodalis/console-kit';
import ToolRow from './ToolRow';
import { CheckIcon, CopyIcon } from './icons';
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

/** The clipboard API, else (a server reached over plain HTTP has none) a hidden field and the old copy command. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the old way
  }
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.append(field);
  field.select();
  try {
    return typeof document.execCommand === 'function' && document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    // selecting the field moved the focus: it goes back where it was
    before?.focus();
  }
}

/** Copies an answer's Markdown source and says so for two seconds; visible on hover and on focus, reachable with Tab. */
function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const [failed, setFailed] = useState(false);
  async function copy() {
    const ok = await copyText(text);
    setCopied(ok);
    setFailed(!ok);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setCopied(false); setFailed(false); }, 2000);
  }
  return (
    <div className="flex items-center gap-1 text-xs text-muted">
      <button type="button" aria-label={t('copy')} title={t('copy')} onClick={() => void copy()} className="rounded p-1 opacity-0 transition-opacity hover:bg-control hover:text-text focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary group-hover:opacity-100">
        {copied ? <CheckIcon width={14} height={14} /> : <CopyIcon width={14} height={14} />}
      </button>
      <span aria-live="polite" className={failed ? 'text-error' : ''}>{copied ? t('copied') : failed ? t('copyFailed') : ''}</span>
    </div>
  );
}

/** Three dots while the model works and nothing else shows it (no text streaming, no running call). */
function Working() {
  const { t } = useI18n();
  const id = useId();
  return (
    <div role="status" aria-labelledby={id} className="flex items-center gap-1 px-1 py-2 text-muted">
      {[0, 150, 300].map(delay => (
        <span key={delay} aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" style={{ animationDelay: `${delay}ms` }} />
      ))}
      <span id={id} className="sr-only">{t('working')}</span>
    </div>
  );
}

/**
 * The conversation: the person's messages, the assistant's as Markdown (a link to a Console page opens in the page behind
 * the panel), calls as rows and approvals as cards. Without `onDecide` (a transcript) nobody decides here.
 */
export default function MessageList({ view, capabilities, onDecide, autoScroll = true }: { view: ConversationView; capabilities?: Capabilities; onDecide?(approval: Approval, decision: Decision): Promise<unknown>; /** Scroll the end into view as items arrive (a transcript); the panel follows the end itself. */ autoScroll?: boolean }) {
  const context = useConsole();
  const { t } = useI18n();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoScroll) end.current?.scrollIntoView?.({ block: 'end' });
  }, [view.items, autoScroll]);
  const last = view.items.length - 1;
  const running = view.status === 'running';
  const lastItem = view.items[last];
  const working = !!onDecide && running && !(lastItem?.kind === 'tool' && lastItem.state === 'waiting') && !(lastItem?.kind === 'tool' && lastItem.state === 'running') && !(lastItem?.kind === 'assistant' && lastItem.text);

  const render = (item: ViewItem, i: number) => {
    if (item.kind === 'user') {
      return (
        <div key={i} className="ml-auto max-w-[85%] rounded-lg bg-primary/10 px-3 py-2 text-sm text-text whitespace-pre-wrap break-words">
          {item.text}
          {item.files && item.files.length > 0 && <p className="mt-1 text-xs text-muted">{t('attached', { files: item.files.join(', ') })}</p>}
        </div>
      );
    }
    if (item.kind === 'assistant') {
      return (
        <div key={item.id} className="group space-y-1">
          {capabilities?.reasoning && item.reasoning && <Reasoning text={item.reasoning} />}
          {item.text && <Markdown onNavigate={route => context.openRoute?.(route)} hrefFor={context.hrefFor}>{item.text}</Markdown>}
          {item.text && !(running && i === last) && <CopyButton text={item.text} />}
        </div>
      );
    }
    const approval = item.approval;
    return <ToolRow key={item.callId} item={item} onDecide={onDecide && approval ? decision => onDecide(approval, decision) : undefined} />;
  };

  return (
    <div className="space-y-3 p-3" aria-live="polite" aria-label={t('conversation')}>
      {view.items.map(render)}
      {working && <Working />}
      <div ref={end} />
    </div>
  );
}
