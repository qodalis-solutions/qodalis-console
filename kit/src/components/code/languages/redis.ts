/** Redis commands, one per line (`SET greeting "hello"`): the command is a keyword, then arguments, strings and `#` comments. */
import { StreamLanguage, type StringStream } from '@codemirror/language';

interface State {
  /** No token on this line yet: the next word is the command. */
  start: boolean;
}

function token(stream: StringStream, state: State): string | null {
  if (stream.sol()) state.start = true;
  if (stream.eatSpace()) return null;
  if (state.start && stream.peek() === '#') {
    stream.skipToEnd();
    return 'comment';
  }
  const quote = stream.peek();
  if (quote === '"' || quote === "'") {
    state.start = false;
    stream.next();
    let escaped = false;
    for (let ch = stream.next(); ch != null; ch = stream.next()) {
      if (ch === quote && !escaped) break;
      escaped = !escaped && ch === '\\';
    }
    return 'string';
  }
  if (state.start) {
    state.start = false;
    stream.match(/^\S+/);
    return 'keyword';
  }
  if (stream.match(/^[+-]?(?:\d+\.?\d*(?:e[+-]?\d+)?|inf)(?=\s|$)/i)) return 'number';
  stream.match(/^\S+/);
  // Option words (EX, NX, WITHSCORES, ...) are upper case
  return /^[A-Z]{2,}$/.test(stream.current()) ? 'atom' : null;
}

export const redisLanguage = StreamLanguage.define<State>({
  name: 'redis',
  startState: () => ({ start: true }),
  copyState: state => ({ ...state }),
  token,
  languageData: { commentTokens: { line: '#' }, closeBrackets: { brackets: ['"', "'"] } },
});
