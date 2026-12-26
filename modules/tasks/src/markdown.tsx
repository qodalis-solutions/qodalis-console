import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useApi } from '@qodalis/console-kit';
import { listPeople } from './api';
import { useI18n } from './i18n';
import { mentionAt } from './taskView';
import type { Person } from './types';

const isHttpUrl = (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value);

const COMPONENTS: Components = {
  a: ({ href, title, children }) =>
    isHttpUrl(href) ? <a href={href} title={title} target="_blank" rel="noopener noreferrer nofollow">{children}</a> : <span>{children}</span>,
  // The Console's CSP loads no images from other hosts: an image shows as a link with its alt text
  img: ({ src, alt }) => (isHttpUrl(src) ? <a href={src} target="_blank" rel="noopener noreferrer nofollow">{alt || src}</a> : <span>{alt}</span>),
  table: ({ children }) => <div className="tasks-md-table"><table>{children}</table></div>,
};

const MENTION = /(^|[^\w@])@([A-Za-z0-9_][A-Za-z0-9_.-]{0,63})/g;

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: Record<string, unknown>;
}

/** A remark plugin: the `@name` in a text becomes a highlighted span (code is left as written). */
function remarkMentions() {
  const visit = (node: MdNode) => {
    if (!node.children || node.type === 'code' || node.type === 'inlineCode' || node.type === 'link') return;
    const next: MdNode[] = [];
    for (const child of node.children) {
      if (child.type !== 'text' || !child.value || !child.value.includes('@')) {
        visit(child);
        next.push(child);
        continue;
      }
      let last = 0;
      for (const m of child.value.matchAll(MENTION)) {
        const name = m[2].replace(/[.-]+$/, '');
        const start = (m.index ?? 0) + m[1].length;
        if (start > last) next.push({ type: 'text', value: child.value.slice(last, start) });
        next.push({ type: 'emphasis', data: { hName: 'span', hProperties: { className: 'tasks-mention' } }, children: [{ type: 'text', value: `@${name}` }] });
        last = start + 1 + name.length;
      }
      if (last < child.value.length) next.push({ type: 'text', value: child.value.slice(last) });
    }
    node.children = next;
  };
  return (tree: MdNode) => visit(tree);
}

const REMARK = [remarkGfm, remarkMentions];

/** Markdown as readers see it. Raw HTML is never parsed into the page; mentions are highlighted. */
export function MarkdownView({ text, empty }: { text: string; empty?: string }) {
  if (!text.trim()) return empty ? <p className="text-sm text-subtle">{empty}</p> : null;
  return (
    <div className="tasks-md" data-testid="markdown-view">
      <ReactMarkdown remarkPlugins={REMARK} components={COMPONENTS}>{text}</ReactMarkdown>
    </div>
  );
}

const MENTIONABLE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

export interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** The accessible name of the text area. */
  label: string;
  /** The project whose people can be mentioned with `@`; none: no autocomplete. */
  project?: string;
  rows?: number;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  invalid?: boolean;
  autoFocus?: boolean;
  /** Ctrl/Cmd+Enter. */
  onSubmit?: () => void;
  /** Keeps the Write / Preview switch (default); off for a small composer. */
  preview?: boolean;
  describedBy?: string;
}

/**
 * A text area for markdown with a Write / Preview switch and `@` mention autocomplete (the project's people, from
 * `GET /people`): arrows move, Enter or Tab pick, Escape closes the list.
 */
export function MarkdownEditor({ value, onChange, label, project, rows = 6, placeholder, disabled, id, invalid, autoFocus, onSubmit, preview = true, describedBy }: MarkdownEditorProps) {
  const { t } = useI18n();
  const api = useApi();
  const area = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [active, setActive] = useState(0);
  const listId = useId();
  const fieldId = useId();

  const at = project && mode === 'write' ? mentionAt(value, caret) : null;
  const query = at && dismissed !== at.start ? at.query : null;

  useEffect(() => {
    if (query === null || !project) return;
    let live = true;
    const timer = setTimeout(() => {
      listPeople(api, project, query, 8).then(
        page => live && (setPeople(page.items.filter(p => MENTIONABLE.test(p.name))), setActive(0)),
        () => live && setPeople([]),
      );
    }, 120);
    return () => { live = false; clearTimeout(timer); };
  }, [api, project, query]);

  const shown = query === null ? [] : people;
  const open = shown.length > 0;

  const pick = useCallback((person: Person) => {
    if (!at) return;
    const next = `${value.slice(0, at.start)}@${person.name} ${value.slice(caret)}`;
    onChange(next);
    const position = at.start + person.name.length + 2;
    setCaret(position);
    setPeople([]);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(position, position);
    });
  }, [at, caret, onChange, value]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => (i + 1) % people.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => (i - 1 + shown.length) % people.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(shown[active]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setDismissed(at?.start ?? null); return; }
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && onSubmit) {
      e.preventDefault();
      onSubmit();
    }
  };

  return (
    <div className="space-y-1.5">
      {preview && (
        <div role="tablist" aria-label={label} className="flex gap-1 text-xs">
          {(['write', 'preview'] as const).map(m => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={`rounded-md px-2.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${mode === m ? 'bg-control text-heading' : 'text-muted hover:text-text'}`}
            >
              {t(m === 'write' ? 'tasks.editor.write' : 'tasks.editor.preview')}
            </button>
          ))}
        </div>
      )}
      {mode === 'preview' ? (
        <div className="min-h-[6rem] rounded-lg border border-field-border bg-field px-3 py-2"><MarkdownView text={value} empty={t('tasks.editor.previewEmpty')} /></div>
      ) : (
        <div className="relative">
          <textarea
            ref={area}
            id={id ?? fieldId}
            value={value}
            rows={rows}
            disabled={disabled}
            autoFocus={autoFocus}
            placeholder={placeholder}
            aria-label={label}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            aria-autocomplete={project ? 'list' : undefined}
            aria-controls={open ? listId : undefined}
            aria-expanded={project ? open : undefined}
            aria-activedescendant={open ? `${listId}-${active}` : undefined}
            role={project ? 'combobox' : undefined}
            onChange={e => { onChange(e.target.value); setCaret(e.target.selectionStart); setDismissed(null); }}
            onSelect={e => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={onKeyDown}
            className="w-full resize-y rounded-lg border border-field-border bg-field px-3 py-2 text-sm text-text placeholder:text-subtle focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary aria-[invalid=true]:border-error disabled:opacity-60"
          />
          {open && (
            <ul id={listId} role="listbox" aria-label={t('tasks.editor.mentions')} className="absolute bottom-full left-0 z-20 mb-1 max-h-48 w-64 max-w-full overflow-y-auto rounded-lg border border-border bg-popover py-1 shadow-xl">
              {shown.map((p, i) => (
                <li key={p.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={e => { e.preventDefault(); pick(p); }}
                    className={`block w-full truncate px-3 py-1.5 text-left text-sm ${i === active ? 'bg-control-hover text-heading' : 'text-text hover:bg-control'}`}
                  >
                    @{p.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
