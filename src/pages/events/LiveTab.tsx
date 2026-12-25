import { useEffect, useMemo, useRef, useState } from 'react';
import { EmptyState, ErrorState } from '@qodalis/console-kit';
import Badge from '../../components/Badge';
import ButtonGroup from '../../components/ButtonGroup';
import { flattenEvent, useWebSocket, type EventEnvelope } from '../../context/WebSocketContext';
import { getEventCatalog, type EventCatalogItem } from '../../api/events';
import { useApi } from '../../hooks/useApi';
import { useI18n } from '../../i18n';
import SourceName from './SourceName';
import { shortSource } from './sourceNames';
import { eventText, eventVariant } from './eventSummary';
import { EventDetail } from './eventParts';

const STORAGE_KEY = 'qcli_events_live_patterns';
const MAX_EVENTS = 200;
const PATTERN = /^[A-Za-z0-9_.:-]*\*?$/;

let counter = 0;
interface LiveEvent { key: number; received: Date; envelope: EventEnvelope }

function remembered(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((p): p is string => typeof p === 'string' && p !== '') : [];
  } catch {
    return [];
  }
}

/** Every catalog type, a page at a time (the picker lists them grouped by plugin). */
async function allTypes(): Promise<EventCatalogItem[]> {
  const out: EventCatalogItem[] = [];
  for (let page = 1; page <= 10; page++) {
    const answer = await getEventCatalog({ page, size: 100 });
    out.push(...answer.items);
    if (out.length >= answer.total || answer.items.length === 0) break;
  }
  return out;
}

/**
 * The live stream of what the person chose to watch: patterns typed as chips, or types picked from the catalog grouped by
 * plugin. Nothing is watched until they choose (the server filters by subscription and audience); the choice is kept in
 * the browser. `*` is accepted when typed: it is the one place the Console asks for everything.
 */
export default function LiveTab() {
  const { t, formatDate } = useI18n();
  const { subscribe, lagged } = useWebSocket();
  const [patterns, setPatterns] = useState<string[]>(remembered);
  const [draft, setDraft] = useState('');
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [held, setHeld] = useState<LiveEvent[]>([]);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const [open, setOpen] = useState<EventEnvelope | null>(null);
  const [picking, setPicking] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  const choose = (next: string[]) => {
    const clean = [...new Set(next)];
    setPatterns(clean);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(clean)); } catch { /* the choice lasts for this page */ }
  };
  const add = () => {
    const pattern = draft.trim();
    if (!pattern || !PATTERN.test(pattern)) return;
    choose([...patterns, pattern]);
    setDraft('');
  };

  const key = patterns.join('\n');
  useEffect(() => {
    if (patterns.length === 0) return undefined;
    return subscribe(patterns, envelope => {
      const next: LiveEvent = { key: ++counter, received: new Date(), envelope };
      const push = (prev: LiveEvent[]) => [...prev, next].slice(-MAX_EVENTS);
      if (pausedRef.current) setHeld(push);
      else setEvents(push);
    });
    // `patterns` is the key's content
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe, key]);

  useEffect(() => {
    if (autoScroll && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [events, autoScroll]);

  const togglePause = () => {
    const next = !paused;
    pausedRef.current = next;
    setPaused(next);
    if (!next && held.length > 0) {
      setEvents(prev => [...prev, ...held].slice(-MAX_EVENTS));
      setHeld([]);
    }
  };

  const catalog = useApi(() => (picking ? allTypes() : Promise.resolve(null)), [picking]);
  const groups = useMemo(() => {
    const by = new Map<string, EventCatalogItem[]>();
    for (const item of catalog.data ?? []) by.set(item.source ?? '', [...(by.get(item.source ?? '') ?? []), item]);
    return [...by.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [catalog.data]);

  return (
    <div className="space-y-3">
      <section aria-label={t('eventsAdmin.liveChoose')} className="space-y-2 rounded-xl border border-border bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-subtle">{t('eventsAdmin.livePatterns')}</span>
          {patterns.map(p => (
            <span key={p} className="inline-flex items-center gap-1 rounded-full bg-control px-2 py-0.5 text-xs font-mono text-text">
              {p}
              <button type="button" aria-label={t('eventsAdmin.liveRemove', { pattern: p })} onClick={() => choose(patterns.filter(x => x !== p))} className="text-muted hover:text-error">×</button>
            </span>
          ))}
          <input
            type="text"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') add(); }}
            placeholder={t('eventsAdmin.livePlaceholder')}
            aria-label={t('eventsAdmin.livePatterns')}
            aria-invalid={draft !== '' && !PATTERN.test(draft)}
            className="w-44 text-xs bg-field border border-field-border text-text rounded px-2 py-1 font-mono focus:outline-none focus:border-primary"
          />
          <button type="button" onClick={add} disabled={!draft.trim() || !PATTERN.test(draft.trim())} className="px-2 py-1 text-xs rounded bg-control hover:bg-control-hover text-text disabled:opacity-50">{t('eventsAdmin.liveAdd')}</button>
          <button type="button" onClick={() => setPicking(p => !p)} aria-expanded={picking} className="ml-auto px-2 py-1 text-xs rounded bg-control hover:bg-control-hover text-text">{t('eventsAdmin.livePick')}</button>
        </div>
        {picking && (
          <div className="max-h-64 overflow-auto space-y-2 border-t border-border pt-2">
            {catalog.loading && !catalog.data ? null : !catalog.data ? (
              <ErrorState title={t('eventsAdmin.catalogFailed')} error={catalog.error} onRetry={catalog.refetch} compact />
            ) : groups.map(([source, items]) => (
              <fieldset key={source} className="space-y-0.5">
                <legend className="text-[11px] uppercase tracking-wide text-subtle">{shortSource(source) || '—'}</legend>
                {items.map(item => (
                  <label key={item.type} className="flex items-center gap-2 text-xs text-text">
                    <input type="checkbox" checked={patterns.includes(item.type)} onChange={e => choose(e.target.checked ? [...patterns, item.type] : patterns.filter(x => x !== item.type))} />
                    <span className="font-mono">{item.type}</span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-subtle">{t('events.shown', { shown: events.length, max: MAX_EVENTS })}</span>
        {lagged > 0 && <Badge variant="warning">{t('eventsAdmin.dropped', { count: lagged })}</Badge>}
        <div className="ml-auto">
          <ButtonGroup
            label={t('eventsAdmin.tabLive')}
            items={[
              { key: 'pause', label: paused ? t('events.resumeHeld', { count: held.length }) : t('events.pause'), tone: paused ? 'warning' : 'default', pressed: paused, onClick: togglePause },
              { key: 'scroll', label: autoScroll ? t('events.autoScrollOn') : t('events.autoScrollOff'), tone: autoScroll ? 'primary' : 'default', pressed: autoScroll, onClick: () => setAutoScroll(!autoScroll) },
              { key: 'clear', label: t('events.clear'), tone: 'danger', onClick: () => { setEvents([]); setHeld([]); } },
            ]}
          />
        </div>
      </div>

      <div
        ref={listRef}
        onScroll={() => {
          const el = listRef.current;
          if (el) setAutoScroll(el.scrollHeight - el.scrollTop - el.clientHeight < 60);
        }}
        className="h-[55vh] overflow-y-auto rounded-xl border border-border bg-surface p-3 font-mono text-xs space-y-0.5"
      >
        {patterns.length === 0 ? (
          <EmptyState className="font-sans" message={t('eventsAdmin.liveNothing')} />
        ) : events.length === 0 ? (
          <div className="text-subtle py-4 text-center font-sans">{t('events.waiting')}</div>
        ) : events.map(ev => {
          const summary = eventText(flattenEvent(ev.envelope), t);
          return (
            <button key={ev.key} type="button" onClick={() => setOpen(ev.envelope)} className="flex w-full items-start gap-2 rounded px-1 py-0.5 text-left hover:bg-control">
              <span className="text-subtle shrink-0">[{formatDate(ev.envelope.time, { timeStyle: 'medium' })}]</span>
              <Badge variant={eventVariant(ev.envelope.type)}>{ev.envelope.type}</Badge>
              <SourceName name={ev.envelope.source} className="text-muted shrink-0" />
              {summary && <span className="text-text truncate font-sans" title={summary}>{summary}</span>}
            </button>
          );
        })}
      </div>
      {open && <EventDetail event={open} onClose={() => setOpen(null)} from="live" />}
    </div>
  );
}
