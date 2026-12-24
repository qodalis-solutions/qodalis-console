import { describe, expect, it } from 'vitest';
import { LOCALES } from '@qodalis/console-kit';
import { RUN_STATUSES } from './types';
import { messages } from './messages';

// The codes of the reader (spec section 8) and of the validation issues (section 4) the Code view and Import translate
const YAML_CODES = ['yaml_syntax', 'yaml_unsupported', 'yaml_duplicate_key', 'unknown_key', 'invalid_type', 'missing_field', 'unknown_node', 'too_large', 'invalid_id', 'duplicate_id', 'unknown_type', 'unknown_port', 'invalid_field', 'invalid_expression', 'missing_permission', 'unknown_permission', 'no_trigger', 'many_triggers', 'unreachable', 'cycle_without_wait', 'no_error_branch'];

// Step errors (spec section 7) and run errors (section 9)
const STEP_ERROR_CODES = ['command_failed', 'permission_denied', 'http_blocked', 'http_status', 'http_error', 'step_timeout', 'step_unavailable', 'config_error', 'step_error', 'step_limit', 'run_timeout', 'state_too_large', 'failed'];

const en = messages.flows.en as Record<string, string>;
const table = (code: string) => (messages.flows as Record<string, Record<string, string>>)[code];
const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

describe('flows messages', () => {
  it('every message key exists in all 11 languages with the same placeholders', () => {
    expect(LOCALES).toHaveLength(11);
    for (const { code } of LOCALES) {
      const texts = table(code);
      expect(Object.keys(en).filter(key => !texts[key]), `${code} lacks`).toEqual([]);
      // No language has keys English lacks
      expect(Object.keys(texts).filter(key => !(key in en)), `${code} extra`).toEqual([]);
      for (const [key, text] of Object.entries(en)) expect(names(texts[key]), `${code} ${key}`).toEqual(names(text));
    }
  });

  it('translates for real: no language but English repeats the English text of a sentence', () => {
    for (const { code } of LOCALES) {
      if (code === 'en') continue;
      const same = Object.entries(en).filter(([key, text]) => text.length > 20 && table(code)[key] === text);
      expect(same.map(([key]) => key), code).toEqual([]);
    }
  });

  it('has the texts the code builds keys for', () => {
    const wanted = [
      ...RUN_STATUSES.map(s => `run.status.${s}`),
      ...['enabled', 'disabled', 'draft', 'missing'].map(s => `state.${s}`),
      ...['trigger', 'control', 'action'].map(g => `builder.group.${g}`),
      ...['pattern', 'reserved', 'taken'].map(p => `builder.nodeIdProblem.${p}`),
      ...['visual', 'code'].map(v => `builder.view.${v}`),
      ...['missing_field', 'invalid_field', 'unknown_type', 'invalid_id'].map(c => `builder.issue.${c}`),
      ...YAML_CODES.map(c => `yaml.error.${c}`),
      ...['errors', 'checking', 'many', 'empty', 'name'].map(r => `code.refused.${r}`),
      ...['not_published', 'flow_busy'].map(c => `run.error.${c}`),
      ...['running', 'waiting', 'completed', 'failed', 'skipped'].map(c => `step.status.${c}`),
      ...['overview', 'versions', 'runs'].map(c => `tab.${c}`),
      ...['not_cancellable', 'not_retryable'].map(c => `runDetail.error.${c}`),
      ...['manual', 'event', 'schedule', 'other'].map(c => `runDetail.triggerKind.${c}`),
      ...STEP_ERROR_CODES.map(c => `error.${c}`),
      ...['code', 'seed'].map(m => `sources.mode.${m}`),
      ...['name_taken', 'code_flow', 'invalid_yaml'].map(c => `import.error.${c}`),
    ];
    expect(wanted.filter(key => !(key in en))).toEqual([]);
  });
});
