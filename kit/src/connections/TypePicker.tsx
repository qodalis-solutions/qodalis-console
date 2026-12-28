import { useEffect, useMemo, useRef, useState } from 'react';
import { INPUT_CLASS } from '../form/styles';
import { useTranslations } from '../i18n/translations';
import messages from './messages';
import { DESCRIPTION_KEYS, TypeIcon, groupTypes, type TypeGroup } from './typeCatalog';
import type { ConnectionType } from './types';

const GROUP_LABELS: Record<TypeGroup, 'connections.groupDatabases' | 'connections.groupDocuments' | 'connections.groupCache' | 'connections.groupOther'> = {
  databases: 'connections.groupDatabases', documents: 'connections.groupDocuments', cache: 'connections.groupCache', other: 'connections.groupOther',
};
/** More types than this get a search box. */
export const SEARCH_THRESHOLD = 8;

/** Step 1 of the connection dialog: the types as cards by group, each with a glyph, one line and whether it can be tested. */
export function TypePicker({ types, onPick }: { types: readonly ConnectionType[]; onPick: (id: string) => void }) {
  const { t } = useTranslations(messages);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const describe = (type: ConnectionType) => type.description ?? (type.id in DESCRIPTION_KEYS ? t(DESCRIPTION_KEYS[type.id as keyof typeof DESCRIPTION_KEYS]) : '');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? types.filter(type => [type.title, type.id, type.kind, describe(type)].some(text => text.toLowerCase().includes(q))) : types;
    // `describe` follows the language
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [types, query, t]);
  const searchable = types.length > SEARCH_THRESHOLD;

  // Focus moves into the step: the search box, else the first card
  useEffect(() => {
    const target = searchable ? searchRef.current : listRef.current?.querySelector<HTMLElement>('button');
    target?.focus();
  }, [searchable]);

  return (
    <div className="space-y-4">
      <p className="text-sm font-medium text-heading">{t('connections.stepTitle')}</p>
      {searchable && (
        <input
          ref={searchRef}
          type="search"
          role="searchbox"
          aria-label={t('connections.searchTypes')}
          placeholder={t('connections.searchTypes')}
          value={query}
          onChange={e => setQuery(e.target.value)}
          autoComplete="off"
          className={INPUT_CLASS}
        />
      )}
      <div ref={listRef} className="space-y-4">
        {shown.length === 0 && <p className="text-xs text-muted">{t('connections.noTypeMatches', { q: query.trim() })}</p>}
        {groupTypes(shown).map(({ group, types: inGroup }) => (
          <div key={group} role="group" aria-label={t(GROUP_LABELS[group])} className="space-y-2">
            <h3 aria-hidden className="text-[11px] uppercase tracking-wide text-subtle">{t(GROUP_LABELS[group])}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {inGroup.map(type => (
                <button
                  key={type.id}
                  type="button"
                  onClick={() => onPick(type.id)}
                  className="flex items-start gap-3 text-left p-3 rounded-lg border border-field-border bg-field hover:bg-control-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="shrink-0 mt-0.5 text-primary"><TypeIcon type={type} /></span>
                  <span className="min-w-0 space-y-0.5">
                    <span className="block text-sm font-medium text-heading">{type.title}</span>
                    {describe(type) && <span className="block text-xs text-muted">{describe(type)}</span>}
                    {type.testable === false && <span className="block text-[11px] text-warning">{t('connections.cannotTest')}</span>}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
