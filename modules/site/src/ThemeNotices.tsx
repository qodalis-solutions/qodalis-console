import { useI18n } from './i18n';
import { Icon } from './icons';
import { parseNotice, type ThemeNotice } from './themesApi';

/**
 * A notice of the server as a sentence: in the Console's language when it has a text for the code and the notice carries what the text needs (`{code, params}`), else the server's own sentence.
 */
export function useNoticeText(): (notice: ThemeNotice) => string {
  const { t, tOr } = useI18n();
  return notice => {
    const { code, message, params } = parseNotice(notice);
    if (!code) return message;
    const key = `site.themes.notice.${code}`;
    if (tOr(key, '') === '') return message;
    const flat = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v]));
    const text = (t as (k: string, p?: Record<string, unknown>) => string)(key, flat);
    // a placeholder the server did not fill: its own sentence is better than a gap
    return /\{\w+\}/.test(text) ? message : text;
  };
}

/** What a theme change, a new site or an export sends back: a tidy list under `label`, each with an info mark. */
export default function ThemeNotices({ notices, label }: { notices: ThemeNotice[]; label: string }) {
  const text = useNoticeText();
  if (notices.length === 0) return null;
  return (
    <ul aria-label={label} data-testid="theme-notices" className="space-y-1.5 rounded-lg border border-border bg-surface p-2.5 text-xs text-text">
      {notices.map((n, i) => (
        <li key={i} className="flex items-start gap-2"><Icon name="info" className="mt-0.5 h-3.5 w-3.5 text-info" /><span className="min-w-0 break-words">{text(n)}</span></li>
      ))}
    </ul>
  );
}
