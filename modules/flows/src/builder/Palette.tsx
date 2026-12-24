import { useMemo, useState } from 'react';
import { SearchBox } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import type { StepCatalogEntry } from '../types';
import { STEP_DRAG_TYPE } from './dragType';

const KNOWN_GROUPS = ['trigger', 'control', 'action'];

/**
 * The step types the server lists (`GET /flows/steps`), grouped: a click adds a node, a trigger type replaces the
 * flow's trigger. Types that are not available are greyed with the reason. Nothing here knows a step by name.
 */
export default function Palette({ catalog, triggerType, readOnly, onAdd, onChangeTrigger, onNewAction }: {
  catalog: StepCatalogEntry[];
  triggerType: string | undefined;
  readOnly: boolean;
  onAdd: (type: string) => void;
  onChangeTrigger: (type: string) => void;
  /** Opens the custom action editor (offered to people who may edit actions). */
  onNewAction?: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  // The three built-in groups have translated headings; a plugin's group is shown as it names it
  const groupTitle = (group: string) => (KNOWN_GROUPS.includes(group) ? t(`flows.builder.group.${group as 'trigger' | 'control' | 'action'}`) : group.charAt(0).toUpperCase() + group.slice(1));
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const found = catalog.filter(e => !q || `${e.title} ${e.type} ${e.description ?? ''}`.toLowerCase().includes(q));
    const order = (g: string) => (KNOWN_GROUPS.includes(g) ? KNOWN_GROUPS.indexOf(g) : KNOWN_GROUPS.length);
    const byGroup = new Map<string, StepCatalogEntry[]>();
    for (const e of found) byGroup.set(e.group, [...(byGroup.get(e.group) ?? []), e]);
    return [...byGroup].sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b));
  }, [catalog, query]);

  return (
    <aside aria-label={t('flows.builder.palette')} className="space-y-3 min-w-0 order-2 lg:order-none lg:min-h-0 lg:overflow-y-auto">
      <SearchBox value={query} onApply={setQuery} label={t('flows.builder.palette.search')} />
      {groups.length === 0 && <p className="text-xs text-subtle">{t('flows.builder.palette.none')}</p>}
      {groups.map(([group, entries]) => (
        <section key={group} aria-label={groupTitle(group)} className="space-y-1">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-subtle">{groupTitle(group)}</h3>
          <ul className="space-y-1">
            {entries.map(entry => {
              const trigger = group === 'trigger';
              const current = trigger && entry.type === triggerType;
              const unavailable = !entry.available;
              const label = trigger ? t('flows.builder.palette.changeTrigger', { title: entry.title }) : t('flows.builder.palette.add', { title: entry.title });
              const reason = unavailable ? t('flows.builder.palette.unavailable', { plugin: entry.plugin }) : entry.description;
              return (
                <li key={entry.type}>
                  <button
                    type="button"
                    aria-label={label}
                    aria-pressed={trigger ? current : undefined}
                    disabled={readOnly || unavailable}
                    draggable={!trigger && !readOnly && !unavailable}
                    onDragStart={e => { e.dataTransfer.setData(STEP_DRAG_TYPE, entry.type); e.dataTransfer.effectAllowed = 'copy'; }}
                    title={reason}
                    onClick={() => (trigger ? onChangeTrigger(entry.type) : onAdd(entry.type))}
                    className={`w-full flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
                      current ? 'border-primary/60 bg-primary/10 text-heading' : 'border-border/75 bg-control enabled:hover:bg-control-hover text-text'
                    } ${unavailable ? 'opacity-50 cursor-not-allowed' : readOnly ? 'cursor-not-allowed opacity-70' : ''}`}
                  >
                    <span aria-hidden className="w-4 text-center">{entry.icon ?? '◇'}</span>
                    <span className="min-w-0 truncate">{entry.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {onNewAction && (
        <button type="button" onClick={onNewAction} className="text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded">+ {t('flows.builder.newAction')}</button>
      )}
    </aside>
  );
}
