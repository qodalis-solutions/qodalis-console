import { describe, expect, it } from 'vitest';
import type { ConfigEntry } from '../../types';
import {
  displayValue,
  editChange,
  entryMatches,
  formatDuration,
  fromDraft,
  isChange,
  parseDuration,
  toDraft,
  validateValue,
  validateItems,
  visibleEntries,
} from './configValue';

function entry(patch: Partial<ConfigEntry>): ConfigEntry {
  return {
    key: 'k', label: 'K', description: '', type: 'string', value: null, default: null, source: 'default',
    mutable: true, requiresRestart: false, sensitive: false, ...patch,
  };
}

describe('durations', () => {
  it('parses the server units and formats milliseconds back', () => {
    expect(parseDuration('500ms')).toBe(500);
    expect(parseDuration('30s')).toBe(30_000);
    expect(parseDuration('15m')).toBe(900_000);
    expect(parseDuration('12h')).toBe(43_200_000);
    expect(parseDuration('7d')).toBe(604_800_000);
    expect(parseDuration('7 days')).toBeUndefined();
    expect(parseDuration(5)).toBeUndefined();
    expect(formatDuration(3_600_000)).toBe('1h');
    expect(formatDuration(90_000)).toBe('90s');
    expect(formatDuration(1500)).toBe('1500ms');
    expect(formatDuration(0)).toBe('0s');
  });
});

describe('drafts', () => {
  it('start from the value by type; secrets start empty', () => {
    expect(toDraft('boolean', true)).toBe(true);
    expect(toDraft('string[]', ['a'])).toEqual(['a']);
    expect(toDraft('string[]', null)).toEqual([]);
    expect(toDraft('json', { a: 1 })).toBe('{\n  "a": 1\n}');
    expect(toDraft('json', null)).toBe('');
    expect(toDraft('number', 5)).toBe('5');
    expect(toDraft('secret', 'x')).toBe('');
    expect(toDraft('string', null)).toBe('');
  });

  it('parse numbers and JSON, or say why not', () => {
    expect(fromDraft('number', ' 42 ')).toEqual({ value: 42 });
    expect(fromDraft('number', '')).toEqual({ problem: { key: 'config.invalidNumber' } });
    expect(fromDraft('number', 'abc')).toEqual({ problem: { key: 'config.invalidNumber' } });
    expect(fromDraft('json', '{"a":[1]}')).toEqual({ value: { a: [1] } });
    expect(fromDraft('json', '{a:1}')).toEqual({ problem: { key: 'config.invalidJson' } });
    expect(fromDraft('json', ' ')).toEqual({ problem: { key: 'config.invalidJson' } });
    expect(fromDraft('boolean', false)).toEqual({ value: false });
    expect(fromDraft('string[]', ['x'])).toEqual({ value: ['x'] });
    expect(fromDraft('url', 'https://a')).toEqual({ value: 'https://a' });
  });
});

describe('validateValue (the server rules)', () => {
  it('required', () => {
    expect(validateValue({ type: 'string', validation: { required: true } }, '')?.key).toBe('config.required');
    expect(validateValue({ type: 'string[]', validation: { required: true } }, [])?.key).toBe('config.required');
    expect(validateValue({ type: 'string', validation: { required: true } }, 'x')).toBeNull();
  });

  it('string length, pattern and options; an empty optional string passes', () => {
    const rules = { min: 2, max: 4, pattern: '^[a-z]+$' };
    expect(validateValue({ type: 'string', validation: rules }, 'a')).toEqual({ key: 'config.minLength', params: { min: 2 } });
    expect(validateValue({ type: 'string', validation: rules }, 'abcde')).toEqual({ key: 'config.maxLength', params: { max: 4 } });
    expect(validateValue({ type: 'string', validation: rules }, 'AB')?.key).toBe('config.pattern');
    expect(validateValue({ type: 'string', validation: rules }, '')).toBeNull();
    expect(validateValue({ type: 'string', validation: { options: ['a', 'b'] } }, 'c')?.key).toBe('config.oneOf');
    expect(validateValue({ type: 'string', validation: { pattern: '(' } }, 'x')).toBeNull();
  });

  it('numbers with min and max', () => {
    expect(validateValue({ type: 'number', validation: { min: 1, max: 10 } }, 0)).toEqual({ key: 'config.min', params: { min: 1 } });
    expect(validateValue({ type: 'number', validation: { min: 1, max: 10 } }, 11)).toEqual({ key: 'config.max', params: { max: 10 } });
    expect(validateValue({ type: 'number', validation: { min: 1, max: 10 } }, 5)).toBeNull();
    expect(validateValue({ type: 'number' }, Number.NaN)?.key).toBe('config.invalidNumber');
  });

  it('enums', () => {
    expect(validateValue({ type: 'enum', validation: { options: ['debug', 'info'] } }, 'info')).toBeNull();
    expect(validateValue({ type: 'enum', validation: { options: ['debug', 'info'] } }, 'x')).toEqual({ key: 'config.oneOf', params: { options: 'debug, info' } });
  });

  it('lists: item count, item pattern and options', () => {
    expect(validateValue({ type: 'string[]', validation: { min: 1 } }, [])?.key).toBe('config.minItems');
    expect(validateValue({ type: 'string[]', validation: { max: 1 } }, ['a', 'b'])?.key).toBe('config.maxItems');
    expect(validateValue({ type: 'string[]', validation: { pattern: '^https?://' } }, ['ftp://x'])).toEqual({ key: 'config.itemPattern', params: { item: 'ftp://x', pattern: '^https?://' } });
    expect(validateValue({ type: 'string[]', validation: { options: ['a'] } }, ['b'])?.key).toBe('config.itemOneOf');
  });

  it('URLs must be absolute; empty is no URL', () => {
    expect(validateValue({ type: 'url' }, 'example.com')?.key).toBe('config.invalidUrl');
    expect(validateValue({ type: 'url' }, 'https://example.com/x')).toBeNull();
    expect(validateValue({ type: 'url' }, '')).toBeNull();
    expect(validateValue({ type: 'url', validation: { max: 10 } }, 'https://example.com')?.key).toBe('config.maxLength');
  });

  it('durations with min and max in milliseconds', () => {
    expect(validateValue({ type: 'duration' }, '10 minutes')?.key).toBe('config.invalidDuration');
    expect(validateValue({ type: 'duration', validation: { min: 60_000 } }, '30s')).toEqual({ key: 'config.min', params: { min: '1m' } });
    expect(validateValue({ type: 'duration', validation: { max: 3_600_000 } }, '2h')).toEqual({ key: 'config.max', params: { max: '1h' } });
    expect(validateValue({ type: 'duration' }, '15m')).toBeNull();
  });

  it('booleans and JSON have no rules beyond their type', () => {
    expect(validateValue({ type: 'boolean' }, true)).toBeNull();
    expect(validateValue({ type: 'json' }, { a: 1 })).toBeNull();
  });
});

describe('edits', () => {
  it('a reset sends null; a draft sends its value or its problem', () => {
    const e = entry({ type: 'number', value: 3, validation: { max: 5 } });
    expect(editChange(e, { kind: 'reset' })).toEqual({ value: null });
    expect(editChange(e, { kind: 'set', draft: '4' })).toEqual({ value: 4 });
    expect(editChange(e, { kind: 'set', draft: '9' })).toEqual({ problem: { key: 'config.max', params: { max: 5 } } });
    expect(editChange(e, { kind: 'value', value: 2 })).toEqual({ value: 2 });
  });

  it('a draft equal to the value is no change; a secret draft always is', () => {
    const e = entry({ type: 'string[]', value: ['a'] });
    expect(isChange(e, { kind: 'set', draft: ['a'] })).toBe(false);
    expect(isChange(e, { kind: 'set', draft: ['a', 'b'] })).toBe(true);
    expect(isChange(entry({ type: 'number', value: 1 }), { kind: 'set', draft: 'x' })).toBe(true);
    expect(isChange(entry({ type: 'secret', sensitive: true }), { kind: 'set', draft: '' })).toBe(true);
    expect(isChange(entry({ type: 'string', value: 'a', default: 'a' }), { kind: 'reset' })).toBe(false);
    expect(isChange(entry({ type: 'string', value: 'b', default: 'a' }), { kind: 'reset' })).toBe(true);
    expect(isChange(entry({ type: 'secret', sensitive: true, isSet: true }), { kind: 'reset' })).toBe(true);
    expect(isChange(entry({ type: 'secret', sensitive: true, isSet: false }), { kind: 'reset' })).toBe(false);
  });
});

describe('display and search', () => {
  it('shows values for the diff', () => {
    expect(displayValue(null)).toBe('—');
    expect(displayValue('')).toBe('""');
    expect(displayValue(['a', 'b'])).toBe('a, b');
    expect(displayValue([])).toBe('[]');
    expect(displayValue({ a: 1 })).toBe('{"a":1}');
    expect(displayValue(5)).toBe('5');
  });

  it('matches key, label and description, ignoring case', () => {
    const e = entry({ key: 'cors.origins', label: 'Allowed origins', description: 'Sites that may call the API' });
    expect(entryMatches(e, 'ORIGINS')).toBe(true);
    expect(entryMatches(e, 'allowed')).toBe(true);
    expect(entryMatches(e, 'call the')).toBe(true);
    expect(entryMatches(e, 'jobs')).toBe(false);
    expect(entryMatches(e, '  ')).toBe(true);
  });
});

describe('visibleWhen: startsWith and anyOf', () => {
  const endpoint = (value: string | null) => entry({ key: 'endpoint', value });
  const shown = (when: NonNullable<ConfigEntry['visibleWhen']>, value: string | null = 'x') =>
    visibleEntries([endpoint(value), entry({ key: 'tls', visibleWhen: when })], {}).some(e => e.key === 'tls');

  it('startsWith holds for a text that starts with the string, case-sensitive', () => {
    expect(shown({ key: 'endpoint', startsWith: 'tcp://' }, 'tcp://host:2376')).toBe(true);
    expect(shown({ key: 'endpoint', startsWith: 'tcp://' }, 'unix:///var/run/docker.sock')).toBe(false);
    expect(shown({ key: 'endpoint', startsWith: 'tcp://' }, 'TCP://host')).toBe(false);
  });

  it('startsWith with a list holds for any of them; an empty or missing value never matches', () => {
    const when = { key: 'endpoint', startsWith: ['tcp://', 'https://'] };
    expect(shown(when, 'https://h')).toBe(true);
    expect(shown(when, 'tcp://h')).toBe(true);
    expect(shown(when, 'npipe://h')).toBe(false);
    expect(shown(when, '')).toBe(false);
    expect(shown(when, null)).toBe(false);
    expect(shown({ key: 'endpoint', startsWith: [] }, 'tcp://h')).toBe(false);
  });

  it('startsWith never matches a value that is not text', () => {
    const rows = [entry({ key: 'n', type: 'number', value: 5 }), entry({ key: 'tls', visibleWhen: { key: 'n', startsWith: '5' } })];
    expect(visibleEntries(rows, {}).map(e => e.key)).toEqual(['n']);
  });

  it('anyOf holds when any listed condition holds, each on its own setting', () => {
    const entries = [
      entry({ key: 'a', value: 'x' }), entry({ key: 'b', value: 'y' }),
      entry({ key: 'f', visibleWhen: { anyOf: [{ key: 'a', equals: 'nope' }, { key: 'b', notEmpty: true }] } }),
      entry({ key: 'g', visibleWhen: { anyOf: [{ key: 'a', equals: 'nope' }, { key: 'b', in: ['z'] }] } }),
    ];
    expect(visibleEntries(entries, {}).map(e => e.key)).toEqual(['a', 'b', 'f']);
  });

  it('anyOf nests, and an empty anyOf is never visible', () => {
    const entries = [
      entry({ key: 'a', value: 'tcp://h' }),
      entry({ key: 'n', visibleWhen: { anyOf: [{ anyOf: [{ key: 'a', equals: 'no' }, { key: 'a', startsWith: 'tcp://' }] }] } }),
      entry({ key: 'm', visibleWhen: { anyOf: [{ anyOf: [] }] } }),
      entry({ key: 'e', visibleWhen: { anyOf: [] } }),
    ];
    expect(visibleEntries(entries, {}).map(e => e.key)).toEqual(['a', 'n']);
  });

  it('every form of one condition must hold (as on the server); a condition with no known form is visible', () => {
    expect(shown({ key: 'endpoint', startsWith: 'tcp://', notEmpty: true }, 'tcp://h')).toBe(true);
    expect(shown({ key: 'endpoint', startsWith: 'tcp://', equals: 'tcp://other' }, 'tcp://h')).toBe(false);
    expect(shown({ key: 'endpoint' }, 'x')).toBe(true);
    expect(shown({ key: 'endpoint', somethingNew: 1 } as never, 'x')).toBe(true);
    expect(shown({ somethingNew: 1 } as never, 'x')).toBe(true);
  });

  it('judges a pending edit, not the stored value', () => {
    const entries = [endpoint('unix:///s'), entry({ key: 'tls', visibleWhen: { key: 'endpoint', startsWith: 'tcp://' } })];
    expect(visibleEntries(entries, {}).map(e => e.key)).toEqual(['endpoint']);
    expect(visibleEntries(entries, { endpoint: { kind: 'set', draft: 'tcp://h' } }).map(e => e.key)).toEqual(['endpoint', 'tls']);
  });

  it('a row field is judged against a sibling of the same row, and a hidden cell is not validated', () => {
    const items = {
      fields: [
        { key: 'url', type: 'string' as const },
        { key: 'ca', type: 'string' as const, validation: { required: true }, visibleWhen: { key: 'url', startsWith: ['https://'] } },
        { key: 'either', type: 'string' as const, validation: { required: true }, visibleWhen: { anyOf: [{ key: 'url', equals: 'a' }, { key: 'url', startsWith: 'tcp://' }] } },
      ],
    };
    expect(validateItems(items, [{ url: 'http://h' }])).toBeNull();
    expect(validateItems(items, [{ url: 'https://h' }])).not.toBeNull();
    expect(validateItems(items, [{ url: 'https://h', ca: 'x' }])).toBeNull();
    expect(validateItems(items, [{ url: 'a' }])).not.toBeNull();
    expect(validateItems(items, [{ url: 'a', either: 'v' }])).toBeNull();
  });
});
