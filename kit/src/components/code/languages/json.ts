/** JSON, with `//` and `/* *\/` comments tolerated (the parameters document marks missing values with one): keys, strings, numbers, true/false/null. */
import { StreamLanguage, type StringStream } from '@codemirror/language';

interface State {
  /** Inside a `/* ... *\/` comment that continues on the next line. */
  block: boolean;
}

function token(stream: StringStream, state: State): string | null {
  if (state.block) {
    if (stream.match(/^.*?\*\//)) state.block = false;
    else stream.skipToEnd();
    return 'comment';
  }
  if (stream.eatSpace()) return null;
  if (stream.match('//')) {
    stream.skipToEnd();
    return 'comment';
  }
  if (stream.match('/*')) {
    state.block = true;
    if (stream.match(/^.*?\*\//)) state.block = false;
    else stream.skipToEnd();
    return 'comment';
  }
  if (stream.peek() === '"') {
    stream.next();
    let escaped = false;
    for (let ch = stream.next(); ch != null; ch = stream.next()) {
      if (ch === '"' && !escaped) break;
      escaped = !escaped && ch === '\\';
    }
    // A string followed by a colon is a key
    return stream.match(/^\s*:/, false) ? 'propertyName' : 'string';
  }
  if (stream.match(/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/)) return 'number';
  if (stream.match(/^(?:true|false|null)\b/)) return 'atom';
  if (stream.match(/^[{}[\],:]/)) return 'punctuation';
  stream.next();
  return null;
}

export const jsonLanguage = StreamLanguage.define<State>({
  name: 'json',
  startState: () => ({ block: false }),
  token,
});
