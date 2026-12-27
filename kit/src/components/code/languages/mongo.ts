/** MongoDB shell-like queries (`db.users.find({ age: { $gt: 18 } }).limit(10)`): a small stream grammar, no dependency. */
import { StreamLanguage, type StringStream } from '@codemirror/language';

const KEYWORDS = new Set(['db', 'use', 'var', 'let', 'const', 'new', 'function', 'return']);
const ATOMS = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity']);
const TYPES = new Set(['ObjectId', 'ISODate', 'Date', 'NumberLong', 'NumberInt', 'NumberDecimal', 'UUID', 'Timestamp', 'BinData', 'RegExp']);

interface State {
  /** Inside a `/* ... *\/` comment that goes on to the next line. */
  inBlockComment: boolean;
}

function token(stream: StringStream, state: State): string | null {
  if (state.inBlockComment) {
    if (stream.skipTo('*/')) {
      stream.match('*/');
      state.inBlockComment = false;
    } else stream.skipToEnd();
    return 'comment';
  }
  if (stream.eatSpace()) return null;
  if (stream.match('//')) {
    stream.skipToEnd();
    return 'comment';
  }
  if (stream.match('/*')) {
    state.inBlockComment = true;
    return token(stream, state);
  }
  const quote = stream.peek();
  if (quote === '"' || quote === "'") {
    stream.next();
    let escaped = false;
    for (let ch = stream.next(); ch != null; ch = stream.next()) {
      if (ch === quote && !escaped) break;
      escaped = !escaped && ch === '\\';
    }
    // A string followed by ":" is a key
    return stream.match(/^\s*:/, false) ? 'propertyName' : 'string';
  }
  // A regular expression literal where a value can start: after ( , : [ { or at the start
  if (stream.peek() === '/' && /(^|[(,:[{=]\s*)$/.test(stream.string.slice(0, stream.pos))) {
    if (stream.match(/^\/(?:[^/\\\n]|\\.)+\/[a-z]*/)) return 'regexp';
  }
  if (stream.match(/^-?(?:0x[\da-f]+|\d+\.?\d*(?:e[+-]?\d+)?)/i)) return 'number';
  if (stream.match(/^\$[\w$]*/)) return 'keyword';
  if (stream.match(/^[A-Za-z_][\w$]*/)) {
    const word = stream.current();
    if (KEYWORDS.has(word)) return 'keyword';
    if (ATOMS.has(word)) return 'atom';
    if (TYPES.has(word)) return 'typeName';
    if (stream.string[stream.start - 1] === '.') return stream.match(/^\s*\(/, false) ? 'variableName.function' : 'propertyName';
    return stream.match(/^\s*:/, false) ? 'propertyName' : 'variableName';
  }
  stream.next();
  return /[{}[\]()]/.test(stream.current()) ? 'bracket' : /[.,;:]/.test(stream.current()) ? 'punctuation' : 'operator';
}

export const mongoLanguage = StreamLanguage.define<State>({
  name: 'mongo',
  startState: () => ({ inBlockComment: false }),
  copyState: state => ({ ...state }),
  token,
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } }, closeBrackets: { brackets: ['(', '[', '{', "'", '"'] } },
});
