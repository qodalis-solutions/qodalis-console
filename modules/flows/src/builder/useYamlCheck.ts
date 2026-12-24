import { useEffect, useRef, useState } from 'react';
import { useConsole, type SchemaCodeEditorProps } from '@qodalis/console-kit';
import { API } from '../api';
import { useI18n, type Translate } from '../i18n';
import { messages } from '../messages';
import type { YamlCheckResult, YamlProblem } from '../types';

export const CHECK_DELAY_MS = 400;
/** What the reader checks against: the text of one document is at most 256 KB. */
export const MAX_YAML_BYTES = 256 * 1024;

type CodeEditorError = NonNullable<SchemaCodeEditorProps['errors']>[number];

/** A problem of the text as the editor and the list under it show it. */
export interface CheckProblem extends CodeEditorError {
  code: string;
  field?: string;
}

const known = new Set(Object.keys(messages.flows.en as Record<string, string>).filter(k => k.startsWith('yaml.error.')).map(k => k.slice(11)));
// Codes whose server message holds what the translated sentence cannot (a position, the permissions named)
const DETAIL_CODES = new Set(['invalid_expression', 'invalid_field', 'missing_permission', 'unknown_permission', 'unknown_node', 'unknown_type', 'unknown_port', 'unknown_key']);

/** The words of a problem: the module's own sentence for a code it knows (and the key it names), else the server's message. */
export function problemText(problem: Pick<YamlProblem, 'code' | 'field' | 'message'>, t: Translate): string {
  if (!known.has(problem.code)) return problem.message || problem.code;
  const sentence = t(`flows.yaml.error.${problem.code}` as Parameters<Translate>[0]);
  if (problem.field && !DETAIL_CODES.has(problem.code)) return `${sentence}: ${problem.field}`;
  return DETAIL_CODES.has(problem.code) && problem.message ? `${sentence}: ${problem.message}` : sentence;
}

export interface YamlCheckOptions {
  enabled?: boolean;
  /**
   * A flow's own name and title for the Console's code view of one flow: a text without `name` or `title` keeps them.
   * They are put in front of the text for the check, and the lines of the answer are shifted back.
   */
  defaults?: { name: string; title?: string };
}

const hasKey = (text: string, key: string) => new RegExp(`^${key}\\s*:`, 'm').test(text);

/** The text with the flow's name and title in front when it has none (one document only), and how many lines that added. */
export function withDefaults(text: string, defaults: YamlCheckOptions['defaults']): { text: string; offset: number } {
  if (!defaults || text.trimStart().startsWith('---') || /^---\s*$/m.test(text)) return { text, offset: 0 };
  let head = '';
  if (!hasKey(text, 'name')) head += `name: ${JSON.stringify(defaults.name)}\n`;
  if (!hasKey(text, 'title') && defaults.title) head += `title: ${JSON.stringify(defaults.title)}\n`;
  return { text: head + text, offset: head === '' ? 0 : head.split('\n').length - 1 };
}

const byteLength = (text: string) => new Blob([text]).size;

/**
 * Checks YAML text with the server (`POST /flows/yaml/check`) 400 ms after it stops changing (the first check at once);
 * a newer request cancels the older one, and an answer for older text is ignored. Blank text is not sent.
 */
export function useYamlCheck(text: string, { enabled = true, defaults }: YamlCheckOptions = {}) {
  const { fetch } = useConsole();
  const { t } = useI18n();
  const [state, setState] = useState<{ result: YamlCheckResult | null; offset: number; checkedText: string | null; failure: string | null }>({ result: null, offset: 0, checkedText: null, failure: null });
  const abort = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const answered = useRef(false);
  const name = defaults?.name;
  const title = defaults?.title;

  const blank = text.trim() === '';
  const tooLarge = !blank && byteLength(text) > MAX_YAML_BYTES;
  const active = enabled && !blank && !tooLarge;

  useEffect(() => {
    if (!active) return;
    const prepared = withDefaults(text, name === undefined ? undefined : { name, title });
    const timer = setTimeout(async () => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      const id = ++sequence.current;
      try {
        const res = await fetch(`${API}/yaml/check`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ yaml: prepared.text }), signal: controller.signal, quiet: true });
        const body = (await res.json().catch(() => null)) as (YamlCheckResult & { message?: string; error?: string }) | null;
        if (id !== sequence.current || controller.signal.aborted) return;
        if (!res.ok || !body || !Array.isArray(body.errors)) {
          setState({ result: null, offset: 0, checkedText: text, failure: body?.message ?? body?.error ?? `HTTP ${res.status}` });
        } else {
          answered.current = true;
          setState({ result: { ...body, flows: body.flows ?? [] }, offset: prepared.offset, checkedText: text, failure: null });
        }
      } catch (err) {
        if (id !== sequence.current || controller.signal.aborted) return;
        setState({ result: null, offset: 0, checkedText: text, failure: err instanceof Error ? err.message : String(err) });
      }
    }, answered.current ? CHECK_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [text, active, fetch, name, title]);

  useEffect(() => () => abort.current?.abort(), []);

  const current = state.checkedText === text;
  const checking = active && !current;
  let problems: YamlProblem[] = active || tooLarge ? (state.result?.errors ?? []) : [];
  if (tooLarge) problems = [{ line: 1, column: 1, code: 'too_large', message: '' }];
  const shift = (n: number) => Math.max(1, n - state.offset);
  const errors: CheckProblem[] = problems.map(p => ({ line: tooLarge ? 1 : shift(p.line), column: p.column, code: p.code, field: p.field, message: problemText(p, t) }));
  const result = current && state.result ? { ...state.result, flows: state.result.flows.map(f => ({ ...f, line: shift(f.line) })) } : null;
  return { checking, result: tooLarge ? null : result, errors, failure: active && current ? state.failure : null };
}
