import { describe, expect, it } from 'vitest';
import { LOCALES, createTranslations } from '@qodalis/console-kit';
import { RUN_STATUSES } from './types';
import { messages } from './messages';

// The codes of the reader (spec section 8) and of the validation issues (section 4) the Code view and Import translate
const YAML_CODES = ['yaml_syntax', 'yaml_unsupported', 'yaml_duplicate_key', 'unknown_key', 'invalid_type', 'missing_field', 'unknown_node', 'too_large', 'invalid_id', 'duplicate_id', 'unknown_type', 'unknown_port', 'invalid_field', 'invalid_expression', 'missing_permission', 'unknown_permission', 'no_trigger', 'many_triggers', 'unreachable', 'cycle_without_wait', 'no_error_branch'];

// Step errors (spec section 7) and run errors (section 9)
const STEP_ERROR_CODES = ['command_failed', 'permission_denied', 'http_blocked', 'http_status', 'http_error', 'step_timeout', 'step_unavailable', 'config_error', 'step_error', 'step_limit', 'run_timeout', 'state_too_large', 'failed', 'limit_reached', 'forbidden'];

const en = messages.flows.en as Record<string, string>;
const table = (code: string) => (messages.flows as Record<string, Record<string, string>>)[code];
const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

describe('flows messages', () => {
  it('every message key exists in all 11 languages with the same placeholders', () => {
    expect(LOCALES).toHaveLength(11);
    for (const { code } of LOCALES) {
      const texts = table(code);
      // A count text has a form per plural category of the language (`key_one`, `key_few`, `key_other`, ...): `_other` is in every language
      const base = (key: string) => key.replace(/_(zero|one|two|few|many)$/, '');
      const isPlural = (key: string) => /_(zero|one|two|few|many|other)$/.test(key);
      expect(Object.keys(en).filter(key => !texts[key] && !/_(zero|one|two|few|many)$/.test(key)), `${code} lacks`).toEqual([]);
      // No language has keys English lacks (but its plural forms)
      expect(Object.keys(texts).filter(key => !(key in en) && !(isPlural(key) && base(key) + '_other' in en)), `${code} extra`).toEqual([]);
      for (const [key, text] of Object.entries(texts)) {
        const source = key in en ? en[key] : en[base(key) + '_other'];
        expect(names(text), `${code} ${key}`).toEqual(names(source));
      }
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

  it('counts read right: singular, plural and the languages with more forms', () => {
    const say = (code: string, count: number) => createTranslations(messages, code).t('flows.code.problems', { count });
    expect([say('en', 0), say('en', 1), say('en', 2)]).toEqual(['0 problems', '1 problem', '2 problems']);
    expect([say('de', 1), say('de', 3)]).toEqual(['1 Problem', '3 Probleme']);
    expect([say('fr', 0), say('fr', 1), say('fr', 2)]).toEqual(['0 problème', '1 problème', '2 problèmes']);
    expect([say('ro', 1), say('ro', 2), say('ro', 20)]).toEqual(['1 problemă', '2 probleme', '20 de probleme']);
    expect([say('ru', 1), say('ru', 3), say('ru', 5), say('ru', 21)]).toEqual(['1 проблема', '3 проблемы', '5 проблем', '21 проблема']);
    expect([say('ja', 1), say('ja', 7)]).toEqual(['1 件の問題', '7 件の問題']);
    const imported = (count: number) => createTranslations(messages, 'es').t('flows.import.done', { count });
    expect([imported(1), imported(4)]).toEqual(['Se importó 1 flujo', 'Se importaron 4 flujos']);
  });
});
