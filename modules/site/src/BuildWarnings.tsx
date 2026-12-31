import { useI18n } from './i18n';
import { usePublishWarningText } from './PackWarnings';

/** More warnings than this are folded behind "Show all". */
export const WARNINGS_OPEN_LIMIT = 5;

/**
 * The warnings of a build: plain text only (each one is a React text node, never markup), folded when there are more than five.
 * `label` names the list for assistive technology.
 */
export default function BuildWarnings({ warnings, label }: { warnings: readonly string[]; label: string }) {
  const { t } = useI18n();
  const say = usePublishWarningText();
  if (warnings.length === 0) return null;
  const list = (
    <ul aria-label={label} className="mt-1 max-h-60 space-y-1 overflow-y-auto text-xs text-text">
      {warnings.map((text, i) => <li key={i} className="whitespace-pre-wrap break-words">{say(text)}</li>)}
    </ul>
  );
  if (warnings.length <= WARNINGS_OPEN_LIMIT) return list;
  return (
    <details>
      <summary className="cursor-pointer w-fit text-xs text-muted rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{t('site.publish.warningsShow', { count: warnings.length })}</summary>
      {list}
    </details>
  );
}
