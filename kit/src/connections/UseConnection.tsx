import { useEffect, useMemo, useRef, useState } from 'react';
import Badge from '../components/Badge';
import { INPUT_CLASS } from '../form/styles';
import { useTranslations } from '../i18n/translations';
import messages from './messages';
import { SEARCH_THRESHOLD } from './TypePicker';
import { TypeIcon } from './typeCatalog';
import type { ConnectionChoice, ConnectionType } from './types';

/** An icon source for a connection whose type the server did not describe. */
const unknownType = (choice: ConnectionChoice): ConnectionType => ({ id: choice.type, title: choice.type, kind: choice.kind, fields: [] });

const CARD = 'flex items-start gap-3 text-left p-3 rounded-lg border border-field-border bg-field hover:bg-control-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/**
 * The first step of a dialog with a step of its own: "Use a connection". The connections the host can use as cards (name,
 * type, one line, default, last test), searchable when there are more than eight, and "New connection" for who may write
 * connections; for anyone else a line says who can add one.
 */
export function UseConnection({ choices, types, canCreate, onPick, onNew }: {
  choices: readonly ConnectionChoice[];
  types: readonly ConnectionType[];
  canCreate: boolean;
  onPick: (choice: ConnectionChoice) => void;
  onNew: () => void;
}) {
  const { t } = useTranslations(messages);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const titles = useMemo(() => new Map(types.map(type => [type.id, type])), [types]);
  const searchable = choices.length > SEARCH_THRESHOLD;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return choices;
    return choices.filter(choice => [choice.name, choice.type, titles.get(choice.type)?.title ?? '', choice.description ?? ''].some(text => text.toLowerCase().includes(q)));
  }, [choices, query, titles]);

  // Focus moves into the step: the search box, else the first card
  useEffect(() => {
    const target = searchable ? searchRef.current : listRef.current?.querySelector<HTMLElement>('button');
    target?.focus();
  }, [searchable]);

  return (
    <div className="space-y-4">
      <p className="text-sm font-medium text-heading">{t('connections.useHeading')}</p>
      {searchable && (
        <input
          ref={searchRef}
          type="search"
          role="searchbox"
          aria-label={t('connections.searchConnections')}
          placeholder={t('connections.searchConnections')}
          value={query}
          onChange={e => setQuery(e.target.value)}
          autoComplete="off"
          className={INPUT_CLASS}
        />
      )}
      {choices.length === 0 && <p className="text-xs text-muted">{t('connections.noneUsable')}</p>}
      {searchable && shown.length === 0 && <p className="text-xs text-muted">{t('connections.noConnectionMatches', { q: query.trim() })}</p>}
      {(choices.length > 0 || canCreate) && (
        <div ref={listRef} role="group" aria-label={t('connections.useGroup')} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {shown.map(choice => {
            const type = titles.get(choice.type) ?? unknownType(choice);
            return (
              <button key={choice.name} type="button" onClick={() => onPick(choice)} className={CARD}>
                <span className="shrink-0 mt-0.5 text-primary"><TypeIcon type={type} /></span>
                <span className="min-w-0 space-y-0.5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-heading break-all">{choice.name}</span>
                    {choice.isDefault && <Badge variant="info">{t('connections.badgeDefault')}</Badge>}
                  </span>
                  <span className="block text-xs text-subtle">{type.title}</span>
                  {choice.description && <span className="block text-xs text-muted break-words">{choice.description}</span>}
                  {choice.lastTest && (
                    <span className={`flex items-center gap-1.5 text-[11px] ${choice.lastTest.ok ? 'text-success' : 'text-error'}`}>
                      <span aria-hidden className="inline-block w-1.5 h-1.5 rounded-full bg-current" />
                      {choice.lastTest.ok ? t('connections.lastTestOk') : t('connections.lastTestFailed')}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
          {canCreate && (
            <button type="button" onClick={onNew} className={`${CARD} border-dashed`}>
              <span aria-hidden className="shrink-0 mt-0.5 text-primary text-lg leading-5">+</span>
              <span className="min-w-0 space-y-0.5">
                <span className="block text-sm font-medium text-heading">{t('connections.newTitle')}</span>
                <span className="block text-xs text-muted">{t('connections.newCardHint')}</span>
              </span>
            </button>
          )}
        </div>
      )}
      {!canCreate && <p className="text-xs text-muted">{t('connections.noWrite')}</p>}
    </div>
  );
}
