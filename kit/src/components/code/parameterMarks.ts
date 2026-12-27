/**
 * Marks the query parameters (`@name`, `:name`) in the code editor: a highlight on each one, a warning underline on the
 * ones without a value, and the current value in a tooltip on hover. The caller says where the names are and what they
 * hold (`ParameterMarks`); colors are theme tokens.
 */
import { StateEffect, type Extension, type Range, type Text } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, hoverTooltip, type DecorationSet, type ViewUpdate } from '@codemirror/view';

/** Where a parameter is in the text. */
export interface ParameterMark {
  from: number;
  to: number;
  name: string;
}

/** What `CodeEditor` takes to mark parameters (give a new object when a value changes, so the marks are drawn again). */
export interface ParameterMarks {
  /** The parameters of the whole document text (only the ones in view are drawn; the result is kept until the text changes). */
  find: (text: string) => readonly ParameterMark[];
  /** The tooltip text of a name and whether it has no value; `undefined`: no mark for it. */
  describe: (name: string) => { text: string; missing: boolean } | undefined;
}

/** Sent when the caller's marks changed. */
export const refreshMarks = StateEffect.define<null>();

const mark = Decoration.mark({ class: 'cm-param' });
const missingMark = Decoration.mark({ class: 'cm-param cm-param-missing' });

export function parameterMarksExtension(source: { current: ParameterMarks | undefined }): Extension {
  // The parameters of the document, found again only when the text or the caller's marks change
  let cache: { doc: Text; marks: ParameterMarks; found: readonly ParameterMark[] } | undefined;
  const foundIn = (doc: Text): readonly ParameterMark[] => {
    const marks = source.current;
    if (!marks) return [];
    if (!cache || cache.doc !== doc || cache.marks !== marks) cache = { doc, marks, found: marks.find(doc.toString()) };
    return cache.found;
  };
  const build = (view: EditorView): DecorationSet => {
    const marks = source.current;
    if (!marks) return Decoration.none;
    const out: Range<Decoration>[] = [];
    const found = foundIn(view.state.doc);
    for (const m of found) {
      if (!view.visibleRanges.some(r => m.to >= r.from && m.from <= r.to)) continue;
      const info = marks.describe(m.name);
      if (info) out.push((info.missing ? missingMark : mark).range(m.from, m.to));
    }
    return Decoration.set(out, true);
  };
  const plugin = ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = build(view); }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged || update.transactions.some(tr => tr.effects.some(e => e.is(refreshMarks)))) {
        this.decorations = build(update.view);
      }
    }
  }, { decorations: p => p.decorations });
  const hover = hoverTooltip((view, pos) => {
    const marks = source.current;
    if (!marks) return null;
    const hit = foundIn(view.state.doc).find(m => m.from <= pos && pos <= m.to);
    const info = hit && marks.describe(hit.name);
    if (!hit || !info) return null;
    return {
      pos: hit.from,
      end: hit.to,
      above: true,
      create() {
        const dom = document.createElement('div');
        dom.className = `cm-param-tip${info.missing ? ' cm-param-tip-missing' : ''}`;
        dom.textContent = info.text;
        return { dom };
      },
    };
  }, { hoverTime: 250 });
  const v = (token: string) => `var(--qcli-${token})`;
  const theme = EditorView.baseTheme({
    '.cm-param': { color: v('accent'), backgroundColor: `color-mix(in srgb, ${v('accent')} 14%, transparent)`, borderRadius: '0.25rem' },
    '.cm-param-missing': { color: v('warning'), backgroundColor: `color-mix(in srgb, ${v('warning')} 14%, transparent)`, textDecoration: `underline wavy ${v('warning')}`, textUnderlineOffset: '3px' },
    '.cm-param-tip': { padding: '0.2rem 0.5rem', fontSize: '0.75rem', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', color: v('text') },
    '.cm-param-tip-missing': { color: v('warning') },
  });
  return [plugin, hover, theme];
}
