import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DropdownMenu, EmptyState, ErrorState, SearchBox, Select, SkeletonList, downloadBlob, useConsole, useIsPhone, useStoredJson,
} from '@qodalis/console-kit';
import { getRelations, type DataExplorerObject, type DataExplorerRelations, type DataExplorerSource } from '../api';
import { termsOf } from '../capabilities';
import { useI18n } from '../i18n';
import { STORAGE_PREFIX, isRecord } from '../state/storage';
import type { Tab } from '../state/tabs';
import { noun, nouns } from '../terms';
import { failureOf, type Failure } from '../tree/useObjects';
import { BUTTON } from '../ui';
import DiagramCanvas, { type CanvasHandle } from './DiagramCanvas';
import DiagramList, { ruleText } from './DiagramList';
import { PngFailure, diagramSvg, fileStem, readPalette, svgToPng } from './exportDiagram';
import { layoutDiagram, type Point } from './layout';
import { buildModel, defaultFieldsMode, type FieldsMode, type ModelEdge } from './model';
import Segmented from './Segmented';

export interface DiagramTabProps {
  tab: Tab;
  source: DataExplorerSource;
  /** Opens the object's tab. */
  onOpenObject: (object: DataExplorerObject) => void;
  /** The schema filter changed (undefined: every schema). */
  onNamespace: (namespace: string | undefined) => void;
}

type Load = { key: string; data?: DataExplorerRelations; failure?: Failure };

const FIELD_MODES: readonly FieldsMode[] = ['all', 'keys', 'none'];

/** The schemas each source was seen to have (a filtered diagram still offers the others). */
const seenNamespaces = new Map<string, string[]>();

function validPositions(value: unknown): Record<string, Point> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, Point> = {};
  for (const [id, p] of Object.entries(value)) {
    if (isRecord(p) && Number.isFinite(p.x) && Number.isFinite(p.y)) out[id] = { x: p.x as number, y: p.y as number };
  }
  return out;
}

const validMode = (value: unknown): FieldsMode | null | undefined => (value === null ? null : FIELD_MODES.includes(value as FieldsMode) ? (value as FieldsMode) : undefined);
const validView = (value: unknown): 'diagram' | 'list' | undefined => (value === 'diagram' || value === 'list' ? value : undefined);

/** The relations diagram of a source: its objects as boxes, its foreign keys as lines, laid out in the page. */
export default function DiagramTab({ tab, source, onOpenObject, onNamespace }: DiagramTabProps) {
  const { t, formatNumber } = useI18n();
  const { fetch, apiBase, notify } = useConsole();
  const phone = useIsPhone();
  const terms = termsOf(source);
  const things = nouns(t, terms.object);
  const namespace = tab.namespace;
  const handle = useRef<CanvasHandle>(null);
  const zoomOutput = useRef<HTMLOutputElement | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const lastZoom = useRef('100%');
  const showZoom = useCallback((k: number) => {
    lastZoom.current = `${Math.round(k * 100)}%`;
    const el = zoomOutput.current;
    if (el) el.textContent = lastZoom.current;
  }, []);
  // The readout starts with the zoom the canvas already has (the canvas fits before the readout is there)
  const zoomReadout = useCallback((el: HTMLOutputElement | null) => {
    zoomOutput.current = el;
    if (el) el.textContent = lastZoom.current;
  }, []);

  // The fields shown: the person's own choice for this source, else what the size of the diagram says (`defaultFieldsMode`)
  const [chosenMode, setMode] = useStoredJson<FieldsMode | null>(`${STORAGE_PREFIX}diagram.fields.${apiBase}.${source.name}`, validMode, null);
  const [view, setView] = useStoredJson<'diagram' | 'list'>(`${STORAGE_PREFIX}diagram.view`, validView, 'diagram');
  const positionsKey = `${STORAGE_PREFIX}diagram.positions.${apiBase}.${source.name}.${namespace ?? ''}`;
  const [positions, setPositions] = useStoredJson<Record<string, Point>>(positionsKey, validPositions, {});
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  /** The search sent to the server, when the answer holds fewer objects than the source has. */
  const [serverQuery, setServerQuery] = useState('');
  const [nonce, setNonce] = useState(0);
  const [fitToken, setFitToken] = useState(0);
  const [load, setLoad] = useState<Load | null>(null);

  const key = JSON.stringify([source.name, namespace ?? '', serverQuery, nonce]);
  useEffect(() => {
    const controller = new AbortController();
    getRelations(fetch, source.name, { ...(namespace ? { namespace } : {}), ...(serverQuery ? { q: serverQuery } : {}) }, controller.signal).then(outcome => {
      if (controller.signal.aborted || outcome.kind === 'cancelled') return;
      if (outcome.kind === 'ok') {
        if (!namespace && !serverQuery) {
          seenNamespaces.set(`${apiBase}|${source.name}`, [...new Set(outcome.data.objects.map(o => o.namespace).filter((n): n is string => !!n))].sort());
        }
        setLoad({ key, data: outcome.data });
        setFitToken(n => n + 1);
      } else setLoad({ key, failure: failureOf(outcome) });
    });
    return () => controller.abort();
  }, [fetch, source.name, namespace, serverQuery, nonce, key]);

  const data = load?.data;
  const failure = load?.key === key ? load.failure : undefined;
  const loading = load?.key !== key;

  // `total` says how many objects matched before the list was cut; servers older than 2026-12-27 send none
  const truncated = data?.truncated === true;
  const total = data?.total;

  const mode: FieldsMode = chosenMode ?? defaultFieldsMode(data?.objects.length ?? 0);
  const model = useMemo(() => (data ? buildModel(data, mode, expanded) : null), [data, mode, expanded]);

  // The room the drawing is shown in decides how it is laid out (folded and packed to fill it)
  const [aspect, setAspect] = useState(1.6);
  useEffect(() => {
    const el = body.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) setAspect(Math.max(0.5, Math.min(3, Math.round((el.clientWidth / el.clientHeight) * 4) / 4)));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const layout = useMemo(() => {
    if (!model) return null;
    const several = new Set(model.boxes.map(b => b.namespace).filter(Boolean)).size > 1;
    return layoutDiagram(
      model.boxes.map(b => ({ id: b.id, width: b.width, height: b.height, ...(several && b.namespace ? { region: b.namespace } : {}) })),
      model.edges.map(e => ({ id: e.id, from: e.from, to: e.to, fromY: e.fromY, toY: e.toY })),
      { aspect },
    );
  }, [model, aspect]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !model) return null;
    return new Set(model.boxes.filter(b => b.id.toLowerCase().includes(q) || b.label.toLowerCase().includes(q)).map(b => b.id));
  }, [model, query]);
  // The search jumps to its first match (the one nearest the top left of the diagram)
  useEffect(() => {
    if (!matches || matches.size === 0 || !layout) return;
    const first = [...matches].sort((a, b) => (layout.nodes[a]?.x ?? 0) - (layout.nodes[b]?.x ?? 0) || (layout.nodes[a]?.y ?? 0) - (layout.nodes[b]?.y ?? 0))[0];
    handle.current?.centerOn(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matches]);

  // "Show in diagram": select the object and bring it to the middle
  const focusKey = `${tab.focus ?? ''}:${tab.focusN ?? 0}`;
  const [focusSeen, setFocusSeen] = useState('');
  if (focusSeen !== focusKey && tab.focus && model?.byId.has(tab.focus)) {
    setFocusSeen(focusKey);
    setSelected(tab.focus);
  }
  useEffect(() => {
    if (!tab.focus || !model?.byId.has(tab.focus)) return;
    const id = tab.focus;
    const timer = setTimeout(() => handle.current?.centerOn(id), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.focus, tab.focusN, layout]);

  const labelOf = useCallback((id: string) => model?.byId.get(id)?.label ?? id, [model]);
  const edgeTitle = useCallback((e: ModelEdge) => {
    const r = e.relation;
    return [
      r.name ?? '',
      `${labelOf(r.from.object)} (${r.from.fields.join(', ')}) → ${labelOf(r.to.object)} (${r.to.fields.join(', ')})`,
      r.onDelete ? t('diagram.onDelete', { rule: ruleText(t, r.onDelete) }) : '',
      r.onUpdate ? t('diagram.onUpdate', { rule: ruleText(t, r.onUpdate) }) : '',
      e.nullable ? t('diagram.nullableNote') : '',
    ].filter(Boolean).join('\n');
  }, [labelOf, t]);

  const open = useCallback((id: string) => {
    const o = data?.objects.find(x => x.name === id);
    if (!o) return;
    onOpenObject({
      name: o.name, label: o.label, type: o.type === 'view' ? 'table' : o.type, ...(o.type === 'view' ? { subtype: 'view' } : {}),
      ...(o.namespace ? { namespace: o.namespace } : {}),
    });
  }, [data, onOpenObject]);
  const move = useCallback((id: string, position: Point) => setPositions({ ...positions, [id]: position }), [positions, setPositions]);
  const expand = useCallback((id: string, openIt: boolean) => setExpanded(prev => {
    const next = new Set(prev);
    if (openIt) next.add(id);
    else next.delete(id);
    return next;
  }), []);
  const resetLayout = () => {
    setPositions({});
    setFitToken(n => n + 1);
  };

  async function exportAs(format: 'svg' | 'png') {
    if (!model || !layout || !area.current) return;
    const exported = diagramSvg(model, layout, positions, readPalette(area.current), {
      view: t('diagram.viewBadge'),
      mark: { PK: t('diagram.markPK'), FK: t('diagram.markFK'), UQ: t('diagram.markUQ') },
      more: count => t('diagram.moreFields', { count }),
      notLoaded: count => t('diagram.notLoaded', { count }),
    });
    const name = `${fileStem(source.name)}-diagram.${format}`;
    try {
      if (format === 'svg') downloadBlob(new Blob([exported.svg], { type: 'image/svg+xml;charset=utf-8' }), name);
      else downloadBlob(await svgToPng(exported.svg, exported.width, exported.height, 2), name);
    } catch (err) {
      notify(t('diagram.exportFailed', { message: err instanceof PngFailure ? t('diagram.pngFailed') : err instanceof Error ? err.message : String(err) }), 'error');
    }
  }

  const namespaces = useMemo(() => {
    const own = data ? data.objects.map(o => o.namespace).filter((n): n is string => !!n) : [];
    return [...new Set([...(seenNamespaces.get(`${apiBase}|${source.name}`) ?? []), ...own, ...(namespace ? [namespace] : [])])].sort();
  }, [data, source.name, namespace]);
  const namespaceTerm = terms.namespace ?? 'schema';

  // The body --------------------------------------------------------------------------------------------------------
  const objectCount = data?.objects.length ?? 0;
  const relationCount = model?.edges.length ?? 0;
  let content;
  if (failure) {
    content = (
      <div className="p-3">
        <ErrorState
          title={failure.code === 'not_supported' ? t('diagram.notSupported') : t('diagram.error')}
          error={failure.code === 'not_supported' ? undefined : failure.message || undefined}
          onRetry={failure.code === 'not_supported' ? undefined : () => setNonce(n => n + 1)}
        />
      </div>
    );
  } else if (!data || !model || !layout) {
    content = <div className="p-3"><SkeletonList items={6} label={t('diagram.loading')} /></div>;
  } else if (objectCount === 0) {
    content = <EmptyState message={serverQuery ? t('tree.noMatches', { things, q: serverQuery }) : t('diagram.noObjects', { things })} />;
  } else if (view === 'list') {
    content = <div className="flex-1 min-h-0 overflow-auto"><DiagramList model={model} query={query} label={t('diagram.listLabel', { source: source.name })} onOpen={open} /></div>;
  } else {
    content = (
      <div className={`relative flex-1 min-h-0 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
        <DiagramCanvas
          model={model}
          layout={layout}
          positions={positions}
          selected={selected}
          matches={matches}
          label={t('diagram.canvasLabel', { source: source.name, objects: objectCount, relations: relationCount })}
          edgeTitle={edgeTitle}
          onSelect={setSelected}
          onOpen={open}
          onMove={move}
          onExpand={expand}
          onZoom={showZoom}
          fitToken={fitToken}
          handleRef={handle}
        />
      </div>
    );
  }

  const notices: React.ReactNode[] = [];
  if (data && truncated) {
    notices.push(
      <p key="truncated" role="status" className="px-3 py-1.5 text-xs bg-warning/10 text-warning border-b border-warning/30">
        {total !== undefined
          ? t('diagram.truncated', { shown: formatNumber(objectCount), total: formatNumber(total), things, filter: noun(t, namespaceTerm) })
          : t('diagram.truncatedNoTotal', { shown: formatNumber(objectCount), things, filter: noun(t, namespaceTerm) })}
        {query.trim() && matches?.size === 0 && !serverQuery && (
          <button type="button" className="ml-2 underline" onClick={() => setServerQuery(query.trim())}>{t('diagram.searchAll', { q: query.trim() })}</button>
        )}
      </p>,
    );
  }
  if (serverQuery) {
    notices.push(
      <p key="server" className="px-3 py-1.5 text-xs bg-info/10 text-info border-b border-info/30 flex items-center gap-2">
        <span>{t('diagram.serverFiltered', { q: serverQuery })}</span>
        <button type="button" className="underline" onClick={() => setServerQuery('')}>{t('diagram.clearFilter')}</button>
      </p>,
    );
  }
  if (data && objectCount > 0 && relationCount === 0 && !loading) {
    notices.push(<p key="norel" role="status" className="px-3 py-1.5 text-xs bg-info/10 text-info border-b border-info/30">{t('diagram.noRelationsAmong', { things })}</p>);
  }

  const diagramShown = view === 'diagram' && !!model && objectCount > 0 && !failure;
  const iconButton = 'inline-flex items-center justify-center w-8 h-8 rounded-lg bg-control hover:bg-control-hover text-text text-base leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40';
  return (
    <div ref={area} className="flex flex-col h-full min-h-0 min-w-0" style={phone ? { height: 'calc(100svh - 11rem)', minHeight: '26rem' } : undefined}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2 border-b border-border">
        {namespaces.length > 1 && (
          <div className="w-44">
            <Select
              label={noun(t, namespaceTerm)}
              placeholder={noun(t, namespaceTerm)}
              width="full"
              size="sm"
              options={[{ value: '', label: t('diagram.allNamespaces', { things: nouns(t, namespaceTerm) }) }, ...namespaces.map(n => ({ value: n, label: n }))]}
              value={namespace ?? ''}
              onChange={next => onNamespace(next || undefined)}
            />
          </div>
        )}
        <SearchBox value={query} onApply={setQuery} label={t('tree.searchObjects', { things })} className="sm:!w-48" inputClassName="!py-1 !text-xs" />
        <Segmented
          label={t('diagram.viewLabel')}
          value={view}
          onChange={setView}
          options={[{ value: 'diagram', label: t('diagram.viewDiagram') }, { value: 'list', label: t('diagram.viewList') }]}
        />
        {diagramShown && (
          <>
            <Segmented
              label={t('diagram.fieldsLabel')}
              value={mode}
              onChange={setMode}
              options={[{ value: 'all', label: t('diagram.fieldsAll') }, { value: 'keys', label: t('diagram.fieldsKeys') }, { value: 'none', label: t('diagram.fieldsNone') }]}
            />
            <div className="inline-flex items-center gap-1" role="group" aria-label={t('diagram.zoomLabel')}>
              <button type="button" className={iconButton} aria-label={t('diagram.zoomOut')} title={t('diagram.zoomOut')} onClick={() => handle.current?.zoomOut()}><span aria-hidden>−</span></button>
              <output ref={zoomReadout} aria-label={t('diagram.zoomLevel')} className="min-w-[3rem] text-center text-xs tabular-nums text-muted">100%</output>
              <button type="button" className={iconButton} aria-label={t('diagram.zoomIn')} title={t('diagram.zoomIn')} onClick={() => handle.current?.zoomIn()}><span aria-hidden>+</span></button>
              <button type="button" className={BUTTON} onClick={() => handle.current?.fit()} title={t('diagram.fitHint')}>{t('diagram.fit')}</button>
              <button type="button" className={BUTTON} onClick={() => handle.current?.actualSize()} title={t('diagram.actualHint')}>100%</button>
            </div>
            <button type="button" className={BUTTON} onClick={resetLayout}>{t('diagram.resetLayout')}</button>
          </>
        )}
        <span className="flex-1" />
        <button type="button" className={BUTTON} onClick={() => setNonce(n => n + 1)}>{t('dataExplorer.refresh')}</button>
        {model && objectCount > 0 && (
          <DropdownMenu
            label={t('diagram.export')}
            align="end"
            buttonClassName={BUTTON}
            items={[
              { key: 'svg', label: t('diagram.exportSvg'), onSelect: () => void exportAs('svg') },
              { key: 'png', label: t('diagram.exportPng'), onSelect: () => void exportAs('png') },
            ]}
          >
            {t('diagram.export')} <span aria-hidden>▾</span>
          </DropdownMenu>
        )}
      </div>
      {notices}
      <div ref={body} className="flex-1 min-h-0 flex flex-col min-w-0">{content}</div>
    </div>
  );
}
