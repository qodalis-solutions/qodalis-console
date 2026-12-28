import { defineMessages } from '@qodalis/console-kit';
import en from './messages.en';
import es from './messages.es';
import fr from './messages.fr';
import de from './messages.de';
import pt from './messages.pt';
import it from './messages.it';
import ja from './messages.ja';
import ko from './messages.ko';
import zh from './messages.zh';
import ru from './messages.ru';
import ro from './messages.ro';
import diagramTexts from './messages.diagram';
import accessTexts from './messages.access';
import sourcesTexts from './messages.sources';

/**
 * The data explorer's texts in the Console's 11 languages: one file per language (`messages.<lang>.ts`, English is the
 * source), each holding the namespaces `dataExplorer` (the page), `tree` (the object tree, the describe panel and the
 * object tabs), `editor`, `results` and `saved` (saved queries, history and shortcuts).
 *
 * The nouns a source's `terms` name (`tree.term_*`, `tree.termList_*`) are words of their own: the phrases that hold one
 * are worded so the noun is never inflected by its place (a colon or brackets introduce it), and a phrase with a number
 * takes the form that number needs.
 */
const dataExplorer = defineMessages({
  en: en.dataExplorer, es: es.dataExplorer, fr: fr.dataExplorer, de: de.dataExplorer, pt: pt.dataExplorer, it: it.dataExplorer,
  ja: ja.dataExplorer, ko: ko.dataExplorer, zh: zh.dataExplorer, ru: ru.dataExplorer, ro: ro.dataExplorer,
});
const tree = defineMessages({
  en: en.tree, es: es.tree, fr: fr.tree, de: de.tree, pt: pt.tree, it: it.tree,
  ja: ja.tree, ko: ko.tree, zh: zh.tree, ru: ru.tree, ro: ro.tree,
});
const editor = defineMessages({
  en: en.editor, es: es.editor, fr: fr.editor, de: de.editor, pt: pt.editor, it: it.editor,
  ja: ja.editor, ko: ko.editor, zh: zh.editor, ru: ru.editor, ro: ro.editor,
});
const results = defineMessages({
  en: en.results, es: es.results, fr: fr.results, de: de.results, pt: pt.results, it: it.results,
  ja: ja.results, ko: ko.results, zh: zh.results, ru: ru.results, ro: ro.results,
});
const saved = defineMessages({
  en: en.saved, es: es.saved, fr: fr.saved, de: de.saved, pt: pt.saved, it: it.saved,
  ja: ja.saved, ko: ko.saved, zh: zh.saved, ru: ru.saved, ro: ro.saved,
});

/** The relations diagram and the Access tab: their own files (a table per language each). */
const diagram = defineMessages(diagramTexts);
const access = defineMessages(accessTexts);
/** The data source dialog and the Manage sources panel. */
const sources = defineMessages(sourcesTexts);

export const messages = { dataExplorer, tree, editor, results, saved, diagram, access, sources };
