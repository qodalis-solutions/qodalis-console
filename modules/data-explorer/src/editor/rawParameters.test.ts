import { describe, expect, it } from 'vitest';
import { buildParameters, type ParameterRow } from '../parameters';
import { applyRaw, parseRaw, previewDocument, rawDocument, rowFromNode, type RawMember } from './rawParameters';

const row = (name: string, type: ParameterRow['type'], value = '', extra: Partial<ParameterRow> = {}): ParameterRow => ({ name, type, value, ...extra });
const members = (text: string): RawMember[] => {
  const parsed = parseRaw(text);
  if (!parsed.ok) throw new Error(`does not parse: ${parsed.code}`);
  return parsed.members;
};
/** The rows after the document says `text`. */
const apply = (rows: ParameterRow[], names: string[], text: string) => applyRaw(rows, names, members(text));
const sentBy = (rows: ParameterRow[], names: string[]) => buildParameters(rows, names);

describe('parseRaw', () => {
  it('keeps number literals as written, so a 64-bit integer is never rounded', () => {
    const [big, dec, exp] = members('{ "a": 9007199254740993, "b": 12.50, "c": 1e3 }');
    expect(big.node).toEqual({ kind: 'number', raw: '9007199254740993' });
    expect(dec.node).toEqual({ kind: 'number', raw: '12.50' });
    expect(exp.node).toEqual({ kind: 'number', raw: '1e3' });
  });
  it('reads every JSON type, comments and a trailing comma', () => {
    const m = members('{\n  // a note\n  "s": "x\\n\\u00e9", "b": true, "n": null /* missing */, "l": [1, 2], "o": {"k": [1]}, /* tail */\n}');
    expect(m.map(x => x.key)).toEqual(['s', 'b', 'n', 'l', 'o']);
    expect(m[0].node).toEqual({ kind: 'string', value: 'x\né' });
    expect(m[2]).toMatchObject({ node: { kind: 'null' }, flag: 'missing' });
    expect(m[3].node).toEqual({ kind: 'array', items: [{ kind: 'number', raw: '1' }, { kind: 'number', raw: '2' }] });
    expect(m[4].node.kind).toBe('object');
    expect(m[1].flag).toBeUndefined();
  });
  it('says where and what is wrong', () => {
    expect(parseRaw('{ "a": 1,\n  "b": }')).toMatchObject({ ok: false, code: 'unexpectedChar', line: 2, column: 8, char: '}' });
    expect(parseRaw('{ "a": 1')).toMatchObject({ ok: false, code: 'unexpectedEnd' });
    expect(parseRaw('[1]')).toMatchObject({ ok: false, code: 'notObject' });
    expect(parseRaw('')).toMatchObject({ ok: false, code: 'unexpectedEnd' });
    expect(parseRaw('{ "a": "x }')).toMatchObject({ ok: false, code: 'unterminatedString' });
    expect(parseRaw('{ "a": 1 } x')).toMatchObject({ ok: false, code: 'trailing' });
    expect(parseRaw('{ "a": 01 }')).toMatchObject({ ok: false, code: 'unexpectedChar' });
    expect(parseRaw('{ a: 1 }')).toMatchObject({ ok: false, code: 'unexpectedChar' });
  });
  it('accepts an empty object', () => expect(parseRaw('{}')).toEqual({ ok: true, members: [] }));
});

describe('rawDocument (form to raw)', () => {
  it('writes the values as sent, in the order of the query, with the real JSON types', () => {
    const rows = [
      row('max', 'auto', '5'), row('pattern', 'text', 'A%'), row('since', 'datetime', '2026-01-31T23:00'), row('ids', 'list', '', { items: ['1', '2', '3'], itemType: 'integer' }),
      row('flag', 'boolean', 'true'), row('note', 'null'), row('empty', 'text', '', { empty: true }), row('day', 'date', '2026-02-03'),
    ];
    const text = rawDocument(rows, rows.map(r => r.name));
    const sent = JSON.parse(text);
    expect(sent).toEqual({ max: 5, pattern: 'A%', since: new Date(2026, 0, 31, 23, 0).toISOString(), ids: [1, 2, 3], flag: true, note: null, empty: '', day: '2026-02-03' });
    expect(text).toContain('"ids": [1, 2, 3]');
    expect(Object.keys(sent)).toEqual(rows.map(r => r.name));
  });
  it('marks a missing value and an invalid one with a comment, never with a made-up value', () => {
    const text = rawDocument([row('a', 'auto'), row('b', 'number', 'abc')], ['a', 'b', 'c']);
    expect(text).toContain('"a": null /* missing */');
    expect(text).toContain('"b": "abc" /* invalid */');
    expect(text).toContain('"c": null /* missing */');
  });
  it('keeps the entries no parameter uses, and the ones that were kept as written', () => {
    const previous = members('{ "old": [1, {"x": 2}], "a": {"o": 1} }');
    const text = rawDocument([row('a', 'auto', '1')], ['a'], previous, ['a']);
    expect(text).toBe('{\n  "a": {"o": 1},\n  "old": [1, {"x": 2}]\n}');
    expect(rawDocument([], [])).toBe('{}');
  });
});

describe('raw to form', () => {
  it('takes the type of the JSON value: number, string, boolean, null, list', () => {
    const names = ['n', 's', 'b', 'z', 'l'];
    const { rows, changed } = apply([], names, '{ "n": 5, "s": "5", "b": false, "z": null, "l": ["a", "b"] }');
    expect(changed).toBe(true);
    expect(rows).toEqual([
      { name: 'n', type: 'number', value: '5' }, { name: 's', type: 'text', value: '5' }, { name: 'b', type: 'boolean', value: 'false' },
      { name: 'z', type: 'null', value: '' }, { name: 'l', type: 'list', value: 'a, b', items: ['a', 'b'], itemType: 'text' },
    ]);
    // a string stays text: it is not inferred into the number it looks like
    expect(sentBy(rows, names)).toEqual({ n: 5, s: '5', b: false, z: null, l: ['a', 'b'] });
  });
  it('infers the item type of a list', () => {
    const itemType = (text: string) => apply([], ['l'], `{ "l": ${text} }`).rows[0].itemType;
    expect([itemType('[1, 2]'), itemType('[1, 2.5]'), itemType('["2026-01-01"]'), itemType('["a", "2026-01-01"]'), itemType('[9007199254740993]')]).toEqual(['integer', 'number', 'date', 'text', 'text']);
    expect(sentBy(apply([], ['l'], '{ "l": [1, 2] }').rows, ['l'])).toEqual({ l: [1, 2] });
    // mixed items and nested values are not something a parameter can be
    expect(apply([], ['l', 'o'], '{ "l": [1, "a"], "o": {"a": 1} }').unsupported).toEqual(['l', 'o']);
  });
  it('keeps a date and a date and time when the form already has that type and the string is one', () => {
    const rows = [row('d', 'date', '2026-01-01'), row('t', 'datetime', '2026-01-01T10:00')];
    const out = apply(rows, ['d', 't'], '{ "d": "2026-03-04", "t": "2026-03-04T10:30:00Z" }').rows;
    expect(out[0]).toEqual({ name: 'd', type: 'date', value: '2026-03-04' });
    expect(out[1].type).toBe('datetime');
    expect(sentBy(out, ['d', 't'])).toEqual({ d: '2026-03-04', t: '2026-03-04T10:30:00.000Z' });
    // not a date: text; a date-looking string for a text row stays text
    expect(apply(rows, ['d'], '{ "d": "tomorrow" }').rows[0]).toMatchObject({ type: 'text', value: 'tomorrow' });
    expect(apply([row('x', 'text')], ['x'], '{ "x": "2026-03-04" }').rows[0].type).toBe('text');
  });
  it('a 64-bit integer typed as a number becomes Auto text, and as a string it is text: its digits are sent as written', () => {
    const asNumber = apply([], ['id'], '{ "id": 9007199254740993 }').rows;
    expect(asNumber[0]).toEqual({ name: 'id', type: 'auto', value: '9007199254740993' });
    expect(sentBy(asNumber, ['id'])).toEqual({ id: '9007199254740993' });
    const asString = apply([row('id', 'number', '5')], ['id'], '{ "id": "9007199254740993" }').rows;
    expect(sentBy(asString, ['id'])).toEqual({ id: '9007199254740993' });
    // the form writes it back as the same text
    expect(rawDocument(asNumber, ['id'])).toBe('{\n  "id": "9007199254740993"\n}');
  });
  it('an empty string is an empty text that was meant', () => {
    const rows = apply([], ['e'], '{ "e": "" }').rows;
    expect(rows[0]).toEqual({ name: 'e', type: 'text', value: '', empty: true });
    expect(sentBy(rows, ['e'])).toEqual({ e: '' });
  });
  it('a row that already means the same keeps its type and text (Auto 5 stays Auto when raw says 5)', () => {
    const rows = [row('a', 'auto', '5'), row('b', 'number', '1.50')];
    const result = apply(rows, ['a', 'b'], '{ "a": 5, "b": 1.5 }');
    expect(result.changed).toBe(false);
    expect(result.rows).toEqual(rows);
    // but a string "5" is not what Auto 5 sends
    expect(apply(rows, ['a'], '{ "a": "5", "b": 1.5 }')).toMatchObject({ changed: true, rows: [{ name: 'a', type: 'text', value: '5' }, rows[1]] });
  });
  it('flags unknown keys, absent parameters and placeholders', () => {
    const rows = [row('a', 'auto', '1'), row('b', 'auto', '2')];
    const result = apply(rows, ['a', 'b'], '{ "a": 1, "extra": 3 }');
    expect(result.unused).toEqual(['extra']);
    expect(result.absent).toEqual(['b']);
    // an absent parameter has no value: it is missing in the form
    expect(result.rows[1]).toMatchObject({ name: 'b', value: '' });
    expect(sentBy(result.rows, ['a', 'b'])).toEqual({ a: 1 });
    // a placeholder (`null /* missing */`) is missing, not a null
    const placeholder = apply([row('a', 'date', '2026-01-01')], ['a'], '{ "a": null /* missing */ }');
    expect(placeholder.rows[0]).toMatchObject({ type: 'date', value: '' });
    expect(sentBy(placeholder.rows, ['a'])).toBeUndefined();
    expect(sentBy(apply([], ['a'], '{ "a": null }').rows, ['a'])).toEqual({ a: null });
  });
  it('leaves what the form wrote as invalid alone', () => {
    const rows = [row('n', 'number', 'abc')];
    expect(apply(rows, ['n'], '{ "n": "abc" /* invalid */ }').changed).toBe(false);
  });
  it('rowFromNode gives nothing for an object', () => {
    expect(rowFromNode('o', { key: 'o', node: { kind: 'object' }, src: '{}' }, row('o', 'auto'))).toBeUndefined();
  });
});

describe('round trips: form -> raw -> form changes nothing', () => {
  const rows = [
    row('a', 'auto', '5'), row('b', 'auto', 'hello'), row('c', 'auto', 'true'), row('d', 'text', 'x'), row('e', 'text', '', { empty: true }), row('f', 'number', '1.5'), row('g', 'integer', '7'),
    row('h', 'boolean', 'true'), row('i', 'date', '2026-01-02'), row('j', 'datetime', '2026-01-02T03:04'), row('k', 'null'), row('l', 'list', '', { items: ['1', '2'], itemType: 'integer' }),
    row('m', 'list', '', { items: ['a'], itemType: 'text' }), row('n', 'auto', '9007199254740993'), row('o', 'auto', '007'), row('p', 'datetime', '2026-01-02T03:04:05'), row('q', 'auto'),
    row('r', 'date'), row('s', 'number', 'oops'),
  ];
  const names = rows.map(r => r.name);
  it('every type', () => {
    const text = rawDocument(rows, names);
    const result = applyRaw(rows, names, members(text));
    expect(result.changed).toBe(false);
    expect(result.unsupported).toEqual([]);
    expect(result.absent).toEqual([]);
    // and the same document written again is the same text
    expect(rawDocument(result.rows, names, members(text))).toBe(text);
    // what the document says is what is sent
    const wire = buildParameters(rows, names)!;
    const posted = JSON.parse(text.replace(/\/\*.*?\*\//g, ''));
    for (const [k, v] of Object.entries(wire)) expect(posted[k], k).toEqual(v);
  });
  it('a document starting from nothing becomes rows that send the same values', () => {
    const text = rawDocument(rows.filter(r => r.name !== 's'), names.filter(n => n !== 's'));
    const fromNothing = applyRaw([], names.filter(n => n !== 's'), members(text)).rows;
    const wire = (rs: ParameterRow[]) => JSON.stringify(buildParameters(rs, names.filter(n => n !== 's')));
    // date types become text/number (the form had no type to keep): the strings are the same
    expect(wire(fromNothing)).toBe(wire(rows.filter(r => r.name !== 's')));
  });
});

describe('previewDocument', () => {
  it('is the object as sent, pretty-printed, byte for byte', () => {
    const parameters = { max: 5, ids: [1, 2], since: '2026-01-01T00:00:00.000Z', n: null };
    expect(previewDocument(parameters, [])).toBe(JSON.stringify(parameters, null, 2));
  });
  it('adds a comment line for each value that is missing or refused', () => {
    expect(previewDocument({ a: 1 }, ['b: no value yet'])).toBe('{\n  "a": 1,\n  // b: no value yet\n}'.replace('1,\n', '1\n'));
    expect(previewDocument(undefined, ['b: no value yet'])).toBe('{\n  // b: no value yet\n}');
  });
});

describe('null and missing stay apart', () => {
  it('a null the person typed is a real NULL; only the comment marks a placeholder, and only on a null', () => {
    expect(sentBy(apply([], ['a'], '{ "a": null }').rows, ['a'])).toEqual({ a: null });
    expect(sentBy(apply([], ['a'], '{ "a": null /* note */ }').rows, ['a'])).toEqual({ a: null });
    expect(sentBy(apply([], ['a'], '{ "a": null /* missing */ }').rows, ['a'])).toBeUndefined();
    expect(sentBy(apply([], ['a'], '{ "a": 5 /* missing */ }').rows, ['a'])).toEqual({ a: 5 });
    // the comment belongs to its own entry only
    const m = members('{ "a": null, "b": null /* missing */, "c": null }');
    expect(m.map(x => x.flag)).toEqual([undefined, 'missing', undefined]);
  });
  it('a parameter without a value is written as the placeholder and read back as missing, a Null row as null and read back as Null', () => {
    const rows = [row('a', 'auto'), row('b', 'null'), row('c', 'date')];
    const text = rawDocument(rows, ['a', 'b', 'c']);
    expect(text).toBe('{\n  "a": null /* missing */,\n  "b": null,\n  "c": null /* missing */\n}');
    const back = apply(rows, ['a', 'b', 'c'], text);
    expect(back.changed).toBe(false);
    expect(sentBy(back.rows, ['a', 'b', 'c'])).toEqual({ b: null });
    // from nothing: the placeholder is no value, the plain null is Null
    const fresh = apply([], ['a', 'b'], text).rows;
    expect(sentBy(fresh, ['a', 'b'])).toEqual({ b: null });
    expect(fresh.find(x => x.name === 'b')?.type).toBe('null');
  });
});

describe('numbers a double cannot hold: Form, Raw and Preview show the digits that are sent', () => {
  const DIGITS = '12345678901234567.25';
  const SHORT = '0.12345678901234567891';

  it('a number written in the document stays text in the form and is sent as typed', () => {
    const names = ['a', 'b', 'c'];
    const { rows } = apply([], names, `{ "a": ${DIGITS}, "b": ${SHORT}, "c": 12345678901234567890.0 }`);
    expect(rows).toEqual([
      { name: 'a', type: 'auto', value: DIGITS }, { name: 'b', type: 'auto', value: SHORT }, { name: 'c', type: 'auto', value: '12345678901234567890.0' },
    ]);
    expect(sentBy(rows, names)).toEqual({ a: DIGITS, b: SHORT, c: '12345678901234567890.0' });
  });

  it('the form, the raw document and the preview all hold the same digits', () => {
    const rows: ParameterRow[] = [row('a', 'auto', DIGITS), row('b', 'number', SHORT)];
    const names = ['a', 'b'];
    const sent = sentBy(rows, names);
    expect(sent).toEqual({ a: DIGITS, b: SHORT });
    const raw = rawDocument(rows, names);
    expect(raw).toContain(`"a": "${DIGITS}"`);
    expect(raw).toContain(`"b": "${SHORT}"`);
    const preview = previewDocument(sent, []);
    expect(JSON.parse(preview)).toEqual({ a: DIGITS, b: SHORT });
    // reading the raw document back changes nothing
    const again = apply(rows, names, raw);
    expect(again.changed).toBe(false);
    expect(sentBy(again.rows, names)).toEqual(sent);
  });

  it('a short decimal is still a number', () => {
    const { rows } = apply([], ['p'], '{ "p": 19.99 }');
    expect(rows).toEqual([{ name: 'p', type: 'number', value: '19.99' }]);
    expect(sentBy(rows, ['p'])).toEqual({ p: 19.99 });
  });
});
