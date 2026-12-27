import type { Translate } from '../i18n';
import type { RawState } from './useRawParameters';

/** The message of a document that does not parse, with its place. */
export function rawErrorText(t: Translate, parse: RawState['parse']): string {
  if (parse.ok) return '';
  return t('dataExplorer.rawErrorAt', { line: parse.line, column: parse.column, message: t(`dataExplorer.rawError_${parse.code}`, { char: parse.char ?? '' }) });
}

/** The text that blocks Run while the Raw view is shown: a document that does not parse, or a value no parameter can have. */
export function rawBlockText(t: Translate, raw: RawState): string {
  if (!raw.parse.ok) return t('dataExplorer.rawBlocked', { message: rawErrorText(t, raw.parse) });
  if (raw.applied?.unsupported.length) return t('dataExplorer.rawUnsupported', { names: raw.applied.unsupported.join(', ') });
  return '';
}

