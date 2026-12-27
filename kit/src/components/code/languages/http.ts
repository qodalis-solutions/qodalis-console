/** An HTTP request line (`POST /orders/_search`) followed by a JSON body (Elasticsearch). */
import { StreamLanguage, type StringStream } from '@codemirror/language';

const VERBS = /^(?:GET|POST|PUT|DELETE|HEAD|PATCH|OPTIONS)\b/i;

interface State {
  /** After the verb of the request line: the rest of the line is the path. */
  path: boolean;
}

function token(stream: StringStream, state: State): string | null {
  if (stream.sol()) state.path = false;
  if (stream.eatSpace()) return null;
  if (stream.sol() && stream.match(VERBS)) {
    state.path = true;
    return 'keyword';
  }
  if (state.path) {
    stream.match(/^\S+/);
    state.path = false;
    return 'typeName';
  }
  if (stream.match('//') || (stream.peek() === '#' && stream.sol())) {
    stream.skipToEnd();
    return 'comment';
  }
  const quote = stream.peek();
  if (quote === '"') {
    stream.next();
    let escaped = false;
    for (let ch = stream.next(); ch != null; ch = stream.next()) {
      if (ch === '"' && !escaped) break;
      escaped = !escaped && ch === '\\';
    }
    return stream.match(/^\s*:/, false) ? 'propertyName' : 'string';
  }
  if (stream.match(/^-?\d+\.?\d*(?:e[+-]?\d+)?/i)) return 'number';
  if (stream.match(/^(?:true|false|null)\b/)) return 'atom';
  stream.next();
  return /[{}[\]]/.test(stream.current()) ? 'bracket' : 'punctuation';
}

export const httpLanguage = StreamLanguage.define<State>({
  name: 'http',
  startState: () => ({ path: false }),
  copyState: state => ({ ...state }),
  token,
  languageData: { commentTokens: { line: '//' }, closeBrackets: { brackets: ['(', '[', '{', '"'] } },
});
