import { useEffect, useId, useState } from 'react';
import { useI18n } from './i18n';
import { Icon } from './icons';
import { NAV_GROUPS, navAllowed, navReadOnlyReason, type NavId } from './siteNav';
import type { Abilities } from './siteView';

const NARROW = '(max-width: 899px)';

/** Whether the viewport is narrower than 900 px (false without `matchMedia`, as in tests). */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(NARROW).matches);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const query = matchMedia(NARROW);
    const on = () => setNarrow(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);
  return narrow;
}

/**
 * The site's secondary navigation: the groups and their items as a list of links in a `nav` (the current one has `aria-current="page"`); under 900 px a select with the
 * same groups. An item the viewer may not use is left out; one that opens read-only says why in its title.
 */
export default function SiteNav({ active, can, onOpen, label }: { active: NavId; can: Abilities; onOpen: (id: NavId) => void; label: string }) {
  const { t } = useI18n();
  const narrow = useNarrow();
  const selectId = useId();
  const groups = NAV_GROUPS.map(g => ({ ...g, items: g.items.filter(id => navAllowed(id, can)) })).filter(g => g.items.length > 0);
  const reason = (id: NavId) => {
    const why = navReadOnlyReason(id, can);
    return why ? t(`site.nav.readOnly.${why}`) : undefined;
  };

  if (narrow) {
    return (
      <nav aria-label={label} className="px-4 pt-3">
        <label htmlFor={selectId} className="mb-1 block text-xs text-muted">{t('site.nav.select')}</label>
        <select
          id={selectId}
          value={active}
          onChange={e => onOpen(e.target.value as NavId)}
          className="w-full px-3 py-2 text-sm bg-field border border-field-border rounded-lg text-text focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
        >
          {groups.map(g => (
            <optgroup key={g.id} label={t(`site.nav.group.${g.id}`)}>
              {g.items.map(id => <option key={id} value={id}>{t(`site.nav.${id}`)}</option>)}
            </optgroup>
          ))}
        </select>
      </nav>
    );
  }
  return (
    <nav aria-label={label} className="w-56 shrink-0 space-y-6 overflow-y-auto border-r border-border py-5 pl-3 pr-3 sm:pl-4">
      {groups.map(g => (
        <div key={g.id}>
          {g.id !== 'overview' && <h3 className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-wider text-subtle">{t(`site.nav.group.${g.id}`)}</h3>}
          <ul className="space-y-0.5">
            {g.items.map(id => {
              const on = id === active;
              const danger = id === 'danger';
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onOpen(id)}
                    aria-current={on ? 'page' : undefined}
                    title={reason(id)}
                    className={`relative flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      on ? 'bg-primary/10 font-medium text-heading' : `${danger ? 'text-error/80 hover:text-error' : 'text-muted hover:text-text'} hover:bg-control-hover`
                    }`}
                  >
                    {on && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-primary" />}
                    <Icon name={id} className={`h-4 w-4 ${on && !danger ? 'text-primary' : ''}`} />
                    <span className="truncate">{t(`site.nav.${id}`)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
