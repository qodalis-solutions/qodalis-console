import { describe, expect, it } from 'vitest';
import { checked, custom, email, httpUrl, integer, isBlank, json, maxCount, maxLength, minCount, minLength, number, pattern, required } from './rules';

const run = (rule: (v: never, f: never) => unknown, value: unknown) => rule(value as never, {} as never);

describe('rules', () => {
  it('required refuses blank text, null, undefined and empty lists; accepts 0 and false', () => {
    for (const blank of ['', '   ', null, undefined, []]) expect(run(required(), blank)).toEqual({ key: 'formRequired' });
    for (const ok of ['a', 0, false, [1]]) expect(run(required(), ok)).toBeNull();
    expect(isBlank(' ')).toBe(true);
  });

  it('checked needs a ticked box', () => {
    expect(run(checked(), false)).toEqual({ key: 'formRequired' });
    expect(run(checked(), true)).toBeNull();
  });

  it('every other rule accepts a blank value (optional fields)', () => {
    for (const rule of [minLength(3), maxLength(2), pattern(/^a$/), httpUrl(), email(), integer({ min: 1 }), number({ min: 1 }), json()]) {
      expect(run(rule, '')).toBeNull();
      expect(run(rule, '  ')).toBeNull();
    }
  });

  it('checks the length of trimmed text', () => {
    expect(run(minLength(3), ' ab ')).toEqual({ key: 'formTooShort', params: { min: 3 } });
    expect(run(minLength(3), 'abc')).toBeNull();
    expect(run(maxLength(3), 'abcd')).toEqual({ key: 'formTooLong', params: { max: 3 } });
    expect(run(maxLength(3), 'abc')).toBeNull();
  });

  it('matches a pattern, with the generic or a given message', () => {
    expect(run(pattern(/^[a-z]+$/), 'ab1')).toEqual({ key: 'formPattern' });
    expect(run(pattern(/^[a-z]+$/, 'lowercase only'), 'ab1')).toBe('lowercase only');
    expect(run(pattern(/^[a-z]+$/), 'ab')).toBeNull();
  });

  it('accepts only http and https addresses', () => {
    expect(run(httpUrl(), 'https://example.com/x?y=1')).toBeNull();
    expect(run(httpUrl(), 'http://localhost:8080')).toBeNull();
    for (const bad of ['example.com', 'ftp://x.example', 'javascript:alert(1)', 'http://']) expect(run(httpUrl(), bad)).toEqual({ key: 'formUrl' });
  });

  it('accepts an email address', () => {
    expect(run(email(), 'ana@example.com')).toBeNull();
    for (const bad of ['ana', 'ana@', '@example.com', 'a b@example.com']) expect(run(email(), bad)).toEqual({ key: 'formEmail' });
  });

  it('integers and numbers within bounds, from text or numbers', () => {
    expect(run(integer(), '12')).toBeNull();
    expect(run(integer(), 12)).toBeNull();
    expect(run(integer(), '1.5')).toEqual({ key: 'formInteger' });
    expect(run(integer(), 'x')).toEqual({ key: 'formInteger' });
    expect(run(integer({ min: 1, max: 5 }), '0')).toEqual({ key: 'formMin', params: { min: 1 } });
    expect(run(integer({ min: 1, max: 5 }), '6')).toEqual({ key: 'formMax', params: { max: 5 } });
    expect(run(integer({ min: 1, max: 5 }), '5')).toBeNull();
    expect(run(number(), '1.5')).toBeNull();
    expect(run(number(), 'abc')).toEqual({ key: 'formNumber' });
    expect(run(number({ max: 1 }), '1.5')).toEqual({ key: 'formMax', params: { max: 1 } });
  });

  it('parses JSON text', () => {
    expect(run(json(), '{"a":1}')).toBeNull();
    expect(run(json(), '{a')).toEqual({ key: 'formJson' });
  });

  it('runs a rule of your own with every value, for cross-field checks', () => {
    const rule = custom<string, { password: string; again: string }>((again, values) => (again === values.password ? null : 'Does not match'));
    expect(rule('a', { password: 'a', again: 'a' })).toBeNull();
    expect(rule('b', { password: 'a', again: 'b' })).toBe('Does not match');
  });

  it('counts the items of a list field; a blank list is left to required()', () => {
    expect(run(minCount(2), ['a'])).toEqual({ key: 'formMinCount', params: { min: 2 } });
    expect(run(minCount(2), ['a', 'b'])).toBeNull();
    expect(run(maxCount(2), ['a', 'b', 'c'])).toEqual({ key: 'formMaxCount', params: { max: 2 } });
    expect(run(maxCount(2), ['a'])).toBeNull();
    expect(run(minCount(2), [])).toBeNull();
    expect(run(required(), [])).toEqual({ key: 'formRequired' });
    expect(run(required(), '')).toEqual({ key: 'formRequired' });
  });
});
