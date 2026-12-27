import type { DataExplorerSource } from '../api';
import { termsOf } from '../capabilities';
import type { Translate } from '../i18n';
import { noun } from '../terms';
import type { Failure } from './useObjects';

const OWN_TEXTS = ['forbidden', 'object_not_allowed', 'not_supported', 'unknown_object'] as const;

/** The text of a refusal the server's four answers about an object each have (nothing for any other failure). */
export function refusalText(t: Translate, source: DataExplorerSource, failure: Failure): string | undefined {
  const code = OWN_TEXTS.find(c => c === failure.code);
  return code ? t(`tree.refused_${code}`, { thing: noun(t, termsOf(source).object) }) : undefined;
}
