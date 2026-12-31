import { useI18n } from './i18n';
import { usePublishWarningText } from './PackWarnings';
import type { NavId } from './siteNav';
import { knownWarning } from './warningsView';
import { LINK } from './ui';

/** More warnings than this are folded behind "Show all". */
export const WARNINGS_OPEN_LIMIT = 5;

/**
 * The warnings of a build: plain text only (each one is a React text node, never markup), folded when there are more than five.
 * `label` names the list for assistive technology.
 */
export default function BuildWarnings({ warnings, label, onOpen }: { warnings: readonly string[]; label: string; /** Opens the section that fixes a warning (a link beside its sentence); without it the sentence stands alone. */ onOpen?: (id: NavId) => void }) {
  const { t } = useI18n();
  const say = usePublishWarningText();
  if (warnings.length === 0) return null;
  const list = (
    <ul aria-label={label} className="mt-1 max-h-60 space-y-1 overflow-y-auto text-xs text-text">
      {warnings.map((text, i) => {
        // An engine text this Console has a plain sentence for is shown as that sentence (with the screen that fixes it); any other stays as written
        const known = knownWarning(text);
        return known ? (
          <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5" title={text}>
            <span className="min-w-0">{t(known.key, known.params)}</span>
            {known.action && onOpen && <button type="button" className={`${LINK} shrink-0`} onClick={() => onOpen(known.action!.target)}>{t(known.action.label)}</button>}
          </li>
        ) : <li key={i} className="whitespace-pre-wrap break-words">{say(text)}</li>;
      })}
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
