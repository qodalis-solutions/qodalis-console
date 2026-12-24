import { useEffect, useRef, useState } from 'react';
import type { SchemaCodeEditorProps } from '@qodalis/console-kit';
import { useI18n, type Translate } from '../i18n';
import { checkYaml } from './api';
import type { YamlCheckResult } from './types';

// A copy of the flows module's hook (the modules cannot import each other): checks YAML text with the server 400 ms after
// it stops changing, cancels the older request and ignores a stale answer.

export const CHECK_DELAY_MS = 400;
/** The text of one document is at most 256 KB (the reader's limit). */
export const MAX_YAML_BYTES = 256 * 1024;

type CodeEditorError = NonNullable<SchemaCodeEditorProps['errors']>[number];

/** A problem of the text as the editor and the list under it show it. */
export interface CheckProblem extends CodeEditorError {
  code: string;
  field?: string;
}

/** Codes the module has a sentence for (`definitions.yaml.<code>`); any other shows the server's message. */
const KNOWN = new Set(['yaml_syntax', 'yaml_unsupported', 'yaml_duplicate_key', 'unknown_key', 'invalid_type', 'missing_field', 'invalid_field', 'too_large', 'flows_required']);

function problemText(problem: { code: string; field?: string; message: string }, t: Translate): string {
  if (!KNOWN.has(problem.code)) return problem.message || problem.code;
  const sentence = t(`definitions.yaml.${problem.code}` as Parameters<Translate>[0]);
  return problem.field ? `${sentence}: ${problem.field}` : sentence;
}

const hasKey = (text: string, key: string) => new RegExp(`^${key}\\s*:`, 'm').test(text);

/** The text with the job's own name in front when it has none (one document only), and how many lines that added. */
export function withName(text: string, name: string | undefined): { text: string; offset: number } {
  if (!name || /^---\s*$/m.test(text) || hasKey(text, 'name')) return { text, offset: 0 };
  return { text: `name: ${JSON.stringify(name)}\n${text}`, offset: 1 };
}

export function useYamlCheck(text: string, { enabled = true, name }: { enabled?: boolean; name?: string } = {}) {
  const { t } = useI18n();
  const [state, setState] = useState<{ result: YamlCheckResult | null; offset: number; checkedText: string | null; failure: string | null }>({ result: null, offset: 0, checkedText: null, failure: null });
  const abort = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const answered = useRef(false);

  const blank = text.trim() === '';
  const tooLarge = !blank && new Blob([text]).size > MAX_YAML_BYTES;
  const active = enabled && !blank && !tooLarge;

  useEffect(() => {
    if (!active) return;
    const prepared = withName(text, name);
    const timer = setTimeout(async () => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      const id = ++sequence.current;
      try {
        const result = await checkYaml(prepared.text, controller.signal);
        if (id !== sequence.current || controller.signal.aborted) return;
        answered.current = true;
        setState({ result, offset: prepared.offset, checkedText: text, failure: null });
      } catch (err) {
        if (id !== sequence.current || controller.signal.aborted) return;
        const message = (err as { body?: { message?: string } }).body?.message ?? (err instanceof Error ? err.message : String(err));
        setState({ result: null, offset: 0, checkedText: text, failure: message });
      }
    }, answered.current ? CHECK_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [text, active, name]);

  useEffect(() => () => abort.current?.abort(), []);

  const current = state.checkedText === text;
  const shift = (n: number) => Math.max(1, n - state.offset);
  const raw = tooLarge ? [{ line: 1, column: 1, code: 'too_large', message: '' }] : active ? state.result?.errors ?? [] : [];
  const errors: CheckProblem[] = raw.map(p => ({ line: tooLarge ? 1 : shift(p.line), column: p.column, code: p.code, field: p.field, message: problemText(p, t) }));
  return {
    checking: active && !current,
    result: current && !tooLarge ? state.result : null,
    errors,
    failure: active && current ? state.failure : null,
  };
}
