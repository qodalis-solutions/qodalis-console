import { EditorView } from '@codemirror/view';
import { HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';

/** The editor's look, from the Console's theme variables (light and dark follow the page). Shared by the editor and the diff view. */
export const v = (token: string) => `var(--qd-${token})`;
export const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export const theme = EditorView.theme({
  '&': { color: v('text'), backgroundColor: v('field'), borderRadius: '0.5rem', border: `1px solid ${v('field-border')}`, fontSize: '0.75rem' },
  '.qd-code-editor[data-fill] &': { height: '100%' },
  // A filling editor takes its container's height exactly: the scroller's own minimum would let it spill over what follows
  '.qd-code-editor[data-fill] & .cm-scroller': { minHeight: '0', maxHeight: 'none', overflow: 'auto' },
  // The focus is clearly visible: a full-strength primary border and a ring (3:1 against both schemes' field)
  '&.cm-focused': { outline: 'none', borderColor: v('primary'), boxShadow: `0 0 0 1px ${v('primary')}` },
  '.cm-scroller': { fontFamily: MONO, lineHeight: '1.6', minHeight: 'var(--code-editor-min-height, 14rem)', maxHeight: '70vh' },
  '.cm-content': { padding: '0.5rem 0', caretColor: v('heading') },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: v('heading') },
  '.cm-gutters': { backgroundColor: 'transparent', color: v('subtle'), border: 'none', borderRight: `1px solid color-mix(in srgb, ${v('border')} 75%, transparent)` },
  '.cm-activeLine': { backgroundColor: `color-mix(in srgb, ${v('control-hover')} 60%, transparent)` },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: v('muted') },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: `color-mix(in srgb, ${v('primary')} 30%, transparent) !important`,
  },
  '.cm-matchingBracket': { backgroundColor: `color-mix(in srgb, ${v('accent')} 25%, transparent)`, outline: 'none' },
  '.cm-placeholder': { color: v('subtle') },
  '.cm-tooltip': { backgroundColor: v('popover'), color: v('text'), border: `1px solid ${v('border')}`, borderRadius: '0.5rem', overflow: 'hidden' },
  '.cm-tooltip-autocomplete > ul': { fontFamily: MONO, maxHeight: '14rem' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '0.15rem 0.5rem !important' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: `color-mix(in srgb, ${v('primary')} 25%, transparent)`, color: v('heading') },
  '.cm-completionDetail': { color: v('subtle'), fontStyle: 'normal', marginLeft: '0.75rem' },
  '.cm-completionMatchedText': { color: v('accent'), textDecoration: 'none' },
  '.cm-completionInfo': { maxWidth: '18rem', padding: '0.5rem 0.75rem', whiteSpace: 'normal', fontFamily: 'inherit' },
  '.cm-panels': { backgroundColor: v('popover'), color: v('text'), borderColor: v('border') },
  '.cm-panels-top': { borderBottom: `1px solid ${v('border')}` },
  '.cm-search': { fontSize: '0.75rem', padding: '0.25rem 1.75rem 0.25rem 0.5rem' },
  '.cm-search input.cm-textfield': { backgroundColor: v('field'), color: v('text'), border: `1px solid ${v('field-border')}`, borderRadius: '0.375rem', padding: '0.15rem 0.4rem', margin: '0.15rem' },
  '.cm-search input.cm-textfield:focus': { outline: 'none', borderColor: v('primary') },
  '.cm-search button.cm-button': { backgroundColor: v('control'), backgroundImage: 'none', color: v('text'), border: `1px solid ${v('border')}`, borderRadius: '0.375rem', padding: '0.15rem 0.5rem', margin: '0.15rem' },
  '.cm-search button.cm-button:hover': { backgroundColor: v('control-hover') },
  '.cm-search label': { color: v('muted'), margin: '0 0.35rem' },
  '.cm-search button[name=close]': { color: v('muted') },
  '.cm-searchMatch': { backgroundColor: `color-mix(in srgb, ${v('warning')} 25%, transparent)` },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: `color-mix(in srgb, ${v('warning')} 50%, transparent)` },
  '.cm-selectionMatch': { backgroundColor: `color-mix(in srgb, ${v('accent')} 20%, transparent)` },
  '.cm-diagnostic': { padding: '0.25rem 0.5rem' },
  '.cm-diagnostic-error': { borderLeft: `3px solid ${v('error')}` },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: `underline wavy ${v('error')}`, textUnderlineOffset: '3px' },
  '.cm-lint-marker-error': { content: 'none', backgroundColor: v('error'), borderRadius: '50%', width: '0.55em', height: '0.55em', marginTop: '0.4em' },
});

export const highlight = HighlightStyle.define([
  { tag: [tags.propertyName, tags.definition(tags.propertyName)], color: v('primary'), fontWeight: '600' },
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: v('primary'), fontWeight: '600' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: v('success') },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: v('warning') },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: v('subtle'), fontStyle: 'italic' },
  { tag: [tags.typeName, tags.standard(tags.name), tags.labelName], color: v('info') },
  { tag: [tags.special(tags.name), tags.quote, tags.function(tags.variableName)], color: v('accent') },
  { tag: [tags.operator, tags.punctuation, tags.separator, tags.bracket, tags.squareBracket, tags.brace], color: v('muted') },
]);

