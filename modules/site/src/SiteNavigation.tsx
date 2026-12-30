import { useEffect, useState } from 'react';
import { useI18n } from './i18n';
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
  const groups = NAV_GROUPS.map(g => ({ ...g, items: g.items.filter(id => navAllowed(id, can)) })).filter(g => g.items.length > 0);
  const reason = (id: NavId) => {
    const why = navReadOnlyReason(id, can);
    return why ? t(`site.nav.readOnly.${why}`) : undefined;
  };

  if (narrow) {
    return (
      <nav aria-label={label} className="px-4 pt-3">
        <select
          aria-label={t('site.nav.select')}
          value={active}
          onChange={e => onOpen(e.target.value as NavId)}
          className="w-full px-3 py-1.5 text-sm bg-field border border-field-border rounded-lg text-text focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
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
    <nav aria-label={label} className="w-52 shrink-0 border-r border-border py-4 pl-4 pr-2 sm:pl-6 space-y-4 overflow-y-auto">
      {groups.map(g => (
        <div key={g.id}>
          {g.id !== 'overview' && <h3 className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-subtle">{t(`site.nav.group.${g.id}`)}</h3>}
          <ul className="space-y-0.5">
            {g.items.map(id => {
              const on = id === active;
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onOpen(id)}
                    aria-current={on ? 'page' : undefined}
                    title={reason(id)}
                    className={`w-full text-left px-2 py-1.5 text-sm rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      on ? 'bg-control text-heading font-medium' : 'text-muted hover:bg-control-hover hover:text-text'
                    } ${id === 'danger' ? 'text-error' : ''}`}
                  >
                    {t(`site.nav.${id}`)}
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
