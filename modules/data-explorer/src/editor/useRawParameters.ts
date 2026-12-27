import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ParameterRow } from '../parameters';
import { applyRaw, parseRaw, rawDocument, type RawApplied, type RawMember, type RawParse } from './rawParameters';

export interface RawState {
  text: string;
  /** The reader typed (or pasted): the form takes what the document says. */
  edit: (text: string) => void;
  parse: RawParse;
  /** What a valid document says about the form (undefined while it does not parse). */
  applied: RawApplied | undefined;
  /** Writes the keys the document lacks, as `null /* missing *\/`. */
  addMissing: () => void;
}

/**
 * The parameters as a JSON document that is the form's state in another shape. The form's changes are written to the document
 * only when it no longer says the same (so what the reader types is never reformatted under the caret), and a valid edit of the
 * document goes to the form at once. An invalid document leaves the form as it was and is never rewritten.
 */
export function useRawParameters({ rows, names, onRows }: { rows: readonly ParameterRow[]; names: readonly string[]; onRows: (rows: ParameterRow[]) => void }): RawState {
  const namesKey = names.join('\n');
  // Every name the query has used: the entries of the document for them were written by the form, so they go with the name. Only what the
  // person typed or pasted stays when no parameter has it.
  const seen = useRef(new Set<string>(names));
  const typed = useCallback((members: readonly RawMember[]) => members.filter(m => names.includes(m.key) || !seen.current.has(m.key)), [names]);
  const [text, setText] = useState(() => rawDocument(rows, names));
  const parse = useMemo(() => parseRaw(text), [text]);
  const applied = useMemo(() => (parse.ok ? applyRaw(rows, names, parse.members) : undefined), [parse, rows, namesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const previous = useRef(namesKey);
  useEffect(() => {
    names.forEach(n => seen.current.add(n));
    const namesChanged = previous.current !== namesKey;
    previous.current = namesKey;
    if (!parse.ok || !applied) return;
    if (namesChanged || applied.changed) setText(rawDocument(rows, names, typed(parse.members), applied.unsupported));
  }, [rows, namesKey, parse, applied]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = useCallback((next: string) => {
    if (next === text) return;
    setText(next);
    const parsed = parseRaw(next);
    if (!parsed.ok) return;
    const result = applyRaw(rows, names, parsed.members);
    if (result.changed) onRows(result.rows);
  }, [text, rows, names, onRows]);

  const addMissing = useCallback(() => {
    if (parse.ok && applied) setText(rawDocument(rows, names, typed(parse.members), applied.unsupported));
  }, [parse, applied, rows, names, typed]);

  return { text, edit, parse, applied, addMissing };
}
