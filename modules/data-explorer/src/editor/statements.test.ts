import { describe, expect, it } from 'vitest';
import { statementAt, type EditorLanguage } from './statements';

/** How many statements `statementAt` finds in the text (the highest index any cursor gets, plus one). */
function statementCount(text: string, language: EditorLanguage): number {
  if (language !== 'sql') return text.trim() ? 1 : 0;
  let n = 0;
  for (let at = 0; at <= text.length; at++) {
    const found = statementAt(text, at, language);
    if (found.text) n = Math.max(n, found.index + 1);
  }
  return n;
}

const THREE = 'SELECT 1;\nSELECT 2;\nSELECT 3';

describe('statementAt', () => {
  it('picks the statement around the cursor of three', () => {
    expect(statementAt(THREE, 3, 'sql')).toEqual({ text: 'SELECT 1', index: 0 });
    expect(statementAt(THREE, THREE.indexOf('2'), 'sql')).toEqual({ text: 'SELECT 2', index: 1 });
    expect(statementAt(THREE, THREE.length, 'sql')).toEqual({ text: 'SELECT 3', index: 2 });
  });

  it('gives a cursor just after a ; to the statement before it', () => {
    expect(statementAt(THREE, 9, 'sql')).toEqual({ text: 'SELECT 1', index: 0 });
    expect(statementAt(THREE, 10, 'sql').index).toBe(1);
    expect(statementAt('SELECT 1;', 9, 'sql')).toEqual({ text: 'SELECT 1', index: 0 });
  });

  it('does not cut at a ; inside a string', () => {
    const text = "SELECT 'a;b'; SELECT \"c;d\"; SELECT `e;f`; SELECT [g;h]";
    expect(statementCount(text, 'sql')).toBe(4);
    expect(statementAt(text, text.indexOf('a;b'), 'sql').text).toBe("SELECT 'a;b'");
    expect(statementAt(text, text.indexOf('g;h'), 'sql').text).toBe('SELECT [g;h]');
  });

  it('keeps a doubled quote inside the string', () => {
    const text = "SELECT 'it''s; fine'; SELECT 2";
    expect(statementCount(text, 'sql')).toBe(2);
    expect(statementAt(text, 5, 'sql').text).toBe("SELECT 'it''s; fine'");
  });

  it('does not cut at a ; inside a comment', () => {
    const text = 'SELECT 1 -- a; b\n; /* c; d */ SELECT 2';
    expect(statementCount(text, 'sql')).toBe(2);
    expect(statementAt(text, text.length, 'sql').text).toBe('/* c; d */ SELECT 2');
  });

  it('does not cut at a ; inside a dollar quote, with or without a tag', () => {
    const text = 'CREATE FUNCTION f() AS $$ SELECT 1; SELECT 2; $$; SELECT $tag$ x; y $tag$';
    expect(statementCount(text, 'sql')).toBe(2);
    expect(statementAt(text, 30, 'sql').text).toBe('CREATE FUNCTION f() AS $$ SELECT 1; SELECT 2; $$');
    expect(statementAt(text, text.length, 'sql').text).toBe('SELECT $tag$ x; y $tag$');
  });

  it('does not take $1 or a$b$ for a dollar quote', () => {
    expect(statementCount('SELECT $1; SELECT $2', 'sql')).toBe(2);
    expect(statementCount('SELECT a$b$c; SELECT 2', 'sql')).toBe(2);
  });

  it('skips pieces that are only whitespace', () => {
    expect(statementCount(';;  ;\n', 'sql')).toBe(0);
    expect(statementCount('SELECT 1;;  ; SELECT 2;', 'sql')).toBe(2);
    expect(statementAt('  ;  ', 1, 'sql')).toEqual({ text: '', index: 0 });
  });

  it('takes the statement before when the cursor is in blank space after the last one', () => {
    expect(statementAt('SELECT 1;\n\n\n', 11, 'sql')).toEqual({ text: 'SELECT 1', index: 0 });
  });

  it('gives no statement for an unterminated string or comment (where it ends is not known)', () => {
    expect(statementAt("SELECT 'a; SELECT 2", 3, 'sql')).toEqual({ text: '', index: 0, problem: 'unterminated' });
    expect(statementAt('SELECT 1 /* a; SELECT 2', 3, 'sql')).toEqual({ text: '', index: 0, problem: 'unterminated' });
  });

  it('is the whole text, index 0, for every other language', () => {
    for (const language of ['mongo', 'redis', 'http', 'text'] as const) {
      expect(statementAt(THREE, 12, language)).toEqual({ text: THREE, index: 0 });
    }
    expect(statementCount(THREE, 'redis')).toBe(1);
    expect(statementCount('  ', 'redis')).toBe(0);
  });
});
