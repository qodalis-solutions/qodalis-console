import { useI18n } from '../i18n';
import type { DataExplorerSource } from '../api';
import { hasAccess, hasRelations, termsOf } from '../capabilities';
import { nouns } from '../terms';

const BUTTON = 'inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] text-muted hover:text-text hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** The tree header's two actions, shown by what the source can do: its relations diagram and its account's access. */
export default function SourceTools({ source, onDiagram, onAccess }: { source: DataExplorerSource; onDiagram: () => void; onAccess: () => void }) {
  const { t } = useI18n();
  const relations = hasRelations(source);
  const access = hasAccess(source);
  if (!relations && !access) return null;
  return (
    <div className="flex items-center gap-0.5 shrink-0" role="group" aria-label={t('diagram.tools')}>
      {relations && (
        <button type="button" className={BUTTON} onClick={onDiagram} title={t('diagram.diagramHint', { things: nouns(t, termsOf(source).object) })} aria-keyshortcuts="Alt+G">
          <svg aria-hidden width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <rect x="1.5" y="2" width="5" height="4" rx="1" /><rect x="9.5" y="2" width="5" height="4" rx="1" /><rect x="5.5" y="10" width="5" height="4" rx="1" />
            <path d="M4 6v2h8V6M8 8v2" />
          </svg>
          {t('diagram.diagramButton')}
        </button>
      )}
      {access && (
        <button type="button" className={BUTTON} onClick={onAccess} title={t('diagram.accessHint')} aria-keyshortcuts="Alt+A">
          <svg aria-hidden width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 1.5 2.5 3.5v4c0 3.2 2.3 5.6 5.5 7 3.2-1.4 5.5-3.8 5.5-7v-4Z" /><path d="m5.7 8 1.7 1.7 3-3.2" />
          </svg>
          {t('diagram.accessButton')}
        </button>
      )}
    </div>
  );
}
