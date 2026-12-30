import { parseNotice } from './themesApi';

/** The notices a theme change, a new site or an export sends back, as the server writes them (`<code>: <sentence>`): its own sentence, in a list under `label`. */
export default function ThemeNotices({ notices, label }: { notices: string[]; label: string }) {
  if (notices.length === 0) return null;
  return (
    <ul aria-label={label} data-testid="theme-notices" className="space-y-1 text-xs text-warning">
      {notices.map((n, i) => <li key={i}>{parseNotice(n).message}</li>)}
    </ul>
  );
}
