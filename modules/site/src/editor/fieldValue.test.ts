import { describe, expect, it } from 'vitest';
import { addRow, codePointLength, defaultFor, duplicateRow, isEmptyValue, localErrors, maxLengthOf, moveRow, removeRow, setRow, type AnyField } from './fieldValue';

const f = (extra: Partial<AnyField>): AnyField => ({ name: 'x', label: 'X', type: 'string', ...extra });

describe('fieldValue', () => {
  it('counts code points', () => {
    expect(codePointLength('a😀b')).toBe(3);
  });

  it('has default max lengths per type', () => {
    expect(maxLengthOf(f({}))).toBe(300);
    expect(maxLengthOf(f({ type: 'text' }))).toBe(2000);
    expect(maxLengthOf(f({ type: 'markdown' }))).toBe(20000);
    expect(maxLengthOf(f({ type: 'anchor' }))).toBe(64);
    expect(maxLengthOf(f({ maxLength: 10 }))).toBe(10);
    expect(maxLengthOf(f({ type: 'number' }))).toBeUndefined();
  });

  it('defaults', () => {
    expect(defaultFor(f({ default: 'a' }))).toBe('a');
    expect(defaultFor(f({}))).toBeUndefined();
    expect(defaultFor(f({ type: 'select', required: true, options: [{ value: 'one', label: 'One' }] }))).toBe('one');
    expect(defaultFor(f({ type: 'select', options: [{ value: 'one', label: 'One' }] }))).toBeUndefined();
  });

  it('knows empty values', () => {
    expect(isEmptyValue(f({}), '  ')).toBe(true);
    expect(isEmptyValue(f({}), 'a')).toBe(false);
    expect(isEmptyValue(f({ type: 'number' }), 0)).toBe(false);
    expect(isEmptyValue(f({ type: 'number' }), NaN)).toBe(true);
    expect(isEmptyValue(f({ type: 'boolean' }), false)).toBe(false);
    expect(isEmptyValue(f({ type: 'list' }), [])).toBe(true);
    expect(isEmptyValue(f({ type: 'media' }), null)).toBe(true);
  });

  it('edits lists immutably', () => {
    const list = [{ a: 1 }, { a: 2 }, { a: 3 }];
    expect(setRow(list, 1, { a: 9 })).toEqual([{ a: 1 }, { a: 9 }, { a: 3 }]);
    expect(setRow(list, 1, { a: undefined })[1]).toEqual({});
    expect(moveRow(list, 0, 2)).toEqual([{ a: 2 }, { a: 3 }, { a: 1 }]);
    expect(moveRow(list, 0, 5)).toEqual(list);
    expect(removeRow(list, 1)).toEqual([{ a: 1 }, { a: 3 }]);
    const dup = duplicateRow(list, 0);
    expect(dup).toEqual([{ a: 1 }, { a: 1 }, { a: 2 }, { a: 3 }]);
    expect(dup[0]).not.toBe(dup[1]);
    expect(list).toHaveLength(3);
    expect(addRow(undefined, [f({ name: 'k', default: 'd' }), f({ name: 'z' })])).toEqual([{ k: 'd' }]);
  });

  it('checks locally', () => {
    expect(localErrors(f({ required: true }), '')).toEqual({ key: 'form.error.required' });
    expect(localErrors(f({}), '')).toBeNull();
    expect(localErrors(f({ maxLength: 2 }), 'abc')).toEqual({ key: 'form.error.tooLong', params: { max: 2 } });
    expect(localErrors(f({ type: 'anchor' }), 'Bad Anchor')).toEqual({ key: 'form.error.anchor' });
    expect(localErrors(f({ type: 'anchor' }), 'good-1')).toBeNull();
    expect(localErrors(f({ pattern: '[a-z]+' }), 'ABC')).toEqual({ key: 'form.error.pattern' });
    expect(localErrors(f({ type: 'number', min: 1, max: 5 }), 0)).toEqual({ key: 'form.error.min', params: { min: 1 } });
    expect(localErrors(f({ type: 'number', min: 1, max: 5 }), 6)).toEqual({ key: 'form.error.max', params: { max: 5 } });
    expect(localErrors(f({ type: 'link' }), { type: 'url', url: 'nope' })).toEqual({ key: 'form.error.address' });
    expect(localErrors(f({ type: 'link' }), { type: 'url', url: '/a' })).toBeNull();
    expect(localErrors(f({ type: 'list', maxItems: 1 }), [{}, {}])).toEqual({ key: 'form.error.tooMany', params: { max: 1 } });
  });
});
