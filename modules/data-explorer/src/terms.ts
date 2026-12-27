import type { DataExplorerTerms } from './api';
import type { Translate } from './i18n';

/** A noun a source's `terms` can name: the object, field and namespace words. */
export type TermName = DataExplorerTerms['object'] | DataExplorerTerms['field'] | NonNullable<DataExplorerTerms['namespace']>;

/** The noun in the Console's language, in the plural form its count needs (`count` 1: the singular). */
export function noun(t: Translate, term: TermName, count = 1): string {
  return t(`tree.term_${term}`, { count });
}

/** The first letter in capitals (for a heading made of a noun). */
export function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

/**
 * The plural noun with no number in front of it ("Search: tables"): its own word in every language (the nominative
 * plural), not the form a number takes (Russian puts "5 tables" in the genitive, "таблиц").
 */
export function nouns(t: Translate, term: TermName): string {
  return t(`tree.termList_${term}`);
}
