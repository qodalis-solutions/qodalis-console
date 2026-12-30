import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorState, PageHeader, Skeleton, SkeletonGroup, Spinner, errorText, useApi, useAsync, useConfirm, useConsole, useExtensionHref, usePageContext, useQueryParams } from '@qodalis/console-kit';
import {
  BLOCK_FORMATS, offeredFormats, deleteReport, duplicateReport, exportPath, exportQuery, getReport, getRun, reloadDefinitionSource, runReport, setFavorite,
  type DefinitionSource, type ReportDefinition, type ReportRun, type ReportsCapabilities,
} from './api';
import BlockGrid from './BlockGrid';
import ExportMenu from './ExportMenu';
import { useI18n } from './i18n';
import ParameterForm from './ParameterForm';
import {
  browserTimeZone, datasetOptions, isPinned, paramProblems, paramsFromQuery, paramsToQuery, readPins, sourceTitle, toRequestParams, togglePin, valuesFromRequest, writePins,
  type Abilities, type ParamValues, type Pin,
} from './reportsView';
import RunsTab from './RunsTab';
import SchedulesTab from './SchedulesTab';
import { Alert, BUTTON, PRIMARY_BUTTON, Tabs } from './ui';

type TabId = 'report' | 'runs' | 'schedules';

/** Outer: loads the definition (and keeps it while the id stays); the body below holds the parameter values. */
export default function ReportViewer({ id, can, caps, go, sources = null }: { id: string; can: Abilities; caps: ReportsCapabilities; go: (to: string) => void; sources?: DefinitionSource[] | null }) {
  const { t } = useI18n();
  const api = useApi();
  const def = useAsync(() => getReport(api, id), [api, id]);
  if (def.loading && !def.data) {
    return (
      <SkeletonGroup label={t('reports.loading')} className="p-4 sm:p-6 space-y-3">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </SkeletonGroup>
    );
  }
  if (!def.data) return <div className="p-4 sm:p-6"><ErrorState title={t('reports.viewer.loadFailed')} error={def.error} onRetry={def.refetch} /></div>;
  return <ViewerBody key={`${def.data.id}:${def.data.version ?? 0}`} definition={def.data} can={can} caps={caps} go={go} sources={sources} onChanged={def.refresh} />;
}

function ViewerBody({ definition, can, caps, go, sources, onChanged }: { definition: ReportDefinition; can: Abilities; caps: ReportsCapabilities; go: (to: string) => void; sources: DefinitionSource[] | null; onChanged: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify, user } = useConsole();
  const { confirm, dialog } = useConfirm();
  const [params, setParams] = useQueryParams();
  const id = definition.id;
  usePageContext({ plugin: 'reports', kind: 'report', id, title: definition.title, data: { ...(definition.category ? { category: definition.category } : {}), parameters: definition.parameters.length } });
  const timeZone = useMemo(() => browserTimeZone(), []);
  const [values, setValues] = useState<ParamValues>(() => paramsFromQuery(definition.parameters, params));
  const problems = paramProblems(definition.parameters, values);
  const invalid = Object.keys(problems).length > 0;
  const [run, setRun] = useState<ReportRun | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [favorite, setFavoriteState] = useState(!!definition.favorite);
  const [pins, setPins] = useState<Pin[]>(() => readPins(user.id));
  const requestRef = useRef(0);
  const storedRunId = params.get('run');
  const tab: TabId = (['runs', 'schedules'] as const).find(x => x === params.get('tab')) ?? 'report';
  const showSchedules = caps.schedules && can.schedule;
  const shareHref = useExtensionHref(`/${encodeURIComponent(id)}`);

  const execute = useCallback(async (vals: ParamValues) => {
    if (Object.keys(paramProblems(definition.parameters, vals)).length > 0) return;
    const request = ++requestRef.current;
    setRunning(true);
    setError(null);
    try {
      const result = await runReport(api, id, toRequestParams(definition.parameters, vals), timeZone);
      if (request !== requestRef.current) return;
      setRun(result);
      // The link shows what was run: the parameters, no stored run
      setParams(prev => {
        const next = new URLSearchParams(prev);
        for (const key of [...next.keys()]) if (key.startsWith('p.') || key === 'run') next.delete(key);
        for (const [k, v] of paramsToQuery(definition.parameters, vals)) next.append(k, v);
        return next;
      });
    } catch (err) {
      if (request === requestRef.current) setError(errorText(err));
    } finally {
      if (request === requestRef.current) setRunning(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, id, definition.parameters, timeZone]);

  const loadStored = async (runId: string) => {
    const request = ++requestRef.current;
    setRunning(true);
    setError(null);
    try {
      const stored = await getRun(api, id, runId);
      if (request !== requestRef.current) return;
      setRun(stored);
      setValues(valuesFromRequest(definition.parameters, stored.params));
    } catch (err) {
      if (request === requestRef.current) setError(errorText(err));
    } finally {
      if (request === requestRef.current) setRunning(false);
    }
  };

  // A stored run in the link opens it; otherwise the report runs once with the values of the link (or the defaults)
  const started = useRef(false);
  useEffect(() => {
    if (storedRunId) {
      if (run?.id === storedRunId) return;
      started.current = true;
      // Loading a run from the link is this effect's job: it starts the request, the answer sets the state
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void loadStored(storedRunId);
    } else if (!started.current && tab === 'report') {
      started.current = true;
      void execute(values);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedRunId, tab]);

  const loadedOptions = useMemo(() => {
    const out: Record<string, { value: string; label: string }[]> = {};
    for (const p of definition.parameters) {
      const source = datasetOptions(p);
      const result = source && run?.datasets[source.dataset];
      if (!source || !result) continue;
      const v = result.columns.findIndex(c => c.key === source.value);
      const l = result.columns.findIndex(c => c.key === source.label);
      if (v >= 0) out[p.key] = result.rows.map(row => ({ value: String(row[v]), label: String(row[l >= 0 ? l : v]) }));
    }
    return out;
  }, [definition.parameters, run]);

  const storedRun = !!run && storedRunId === run.id;
  const rowsMissing = storedRun && run.rowsKept === false;

  const toggleFavorite = async () => {
    const next = !favorite;
    setFavoriteState(next);
    try {
      await setFavorite(api, id, next);
    } catch (err) {
      setFavoriteState(!next);
      notify(errorText(err), 'error');
    }
  };

  const duplicate = async () => {
    try {
      const copy = await duplicateReport(api, id);
      notify(t('reports.viewer.duplicated', { title: copy.title }), 'success');
      go(`/${encodeURIComponent(copy.id)}/edit`);
    } catch (err) {
      notify(errorText(err), 'error');
    }
  };

  const reloadSource = async () => {
    const source = definition.originSource;
    if (!source) return;
    try {
      await reloadDefinitionSource(api, source);
      notify(t('reports.sources.reloaded', { title: sourceTitle(source, sources) }), 'success');
      onChanged();
    } catch (err) {
      notify(`${t('reports.sources.reloadFailed')}: ${errorText(err)}`, 'error');
    }
  };

  const remove = () =>
    void confirm({
      title: t('reports.viewer.deleteTitle', { title: definition.title }),
      message: t('reports.viewer.deleteMessage'),
      confirmLabel: t('reports.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteReport(api, id);
          notify(t('reports.viewer.deleted', { title: definition.title }), 'success');
          go('/');
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  const copyLink = async () => {
    const query = new URLSearchParams(paramsToQuery(definition.parameters, values)).toString();
    const url = `${window.location.origin}${shareHref}${query ? `?${query}` : ''}`;
    try {
      await navigator.clipboard.writeText(url);
      notify(t('reports.viewer.linkCopied'), 'success');
    } catch {
      notify(url, 'info');
    }
  };

  const togglePinned = (blockId: string) => {
    const next = togglePin(pins, { reportId: id, blockId, params: toRequestParams(definition.parameters, values) });
    setPins(next);
    writePins(user.id, next);
    notify(isPinned(next, id, blockId) ? t('reports.pin.pinned') : t('reports.pin.unpinned'), 'success');
  };

  const requestParams = toRequestParams(definition.parameters, values);
  const tabs = [
    { id: 'report', label: t('reports.tab.report') },
    { id: 'runs', label: t('reports.tab.runs') },
    ...(showSchedules ? [{ id: 'schedules', label: t('reports.tab.schedules') }] : []),
  ];

  return (
    <>
      <PageHeader
        title={`${definition.icon ? `${definition.icon} ` : ''}${definition.title}`}
        subtitle={definition.description}
        actions={
          <>
            <button type="button" className={BUTTON} onClick={() => go('/')}>{t('reports.back')}</button>
            <button type="button" className={BUTTON} aria-pressed={favorite} onClick={() => void toggleFavorite()}>{favorite ? t('reports.favorite.remove') : t('reports.favorite.add')}</button>
            <button type="button" className={BUTTON} onClick={() => void copyLink()}>{t('reports.viewer.share')}</button>
            {can.run && <ExportMenu formats={offeredFormats(caps).filter(f => !BLOCK_FORMATS.includes(f.format))} timeoutSeconds={caps.timeoutSeconds} disabled={!run || running || invalid} path={format => exportPath(id, exportQuery(format, requestParams, timeZone))} fallbackName={format => `${id}.${format}`} />}
            {can.admin && definition.originSource && <button type="button" className={BUTTON} onClick={() => void reloadSource()}>{t('reports.reload.source')}</button>}
            {can.write && <button type="button" className={BUTTON} onClick={() => void duplicate()}>{t('reports.duplicate')}</button>}
            {can.write && definition.origin !== 'code' && <button type="button" className={BUTTON} onClick={() => go(`/${encodeURIComponent(id)}/edit`)}>{t('reports.edit')}</button>}
            {can.write && definition.origin !== 'code' && <button type="button" className={BUTTON} onClick={remove}>{t('reports.delete')}</button>}
          </>
        }
      />
      <Tabs tabs={tabs} active={tab} label={definition.title} onChange={tabId => setParams(prev => { const next = new URLSearchParams(prev); next.delete('runpage'); next.delete('runsize'); if (tabId === 'report') next.delete('tab'); else next.set('tab', tabId); return next; })} />
      <div className="p-4 sm:p-6 space-y-4">
        {definition.origin !== 'code' && definition.originSource && (
          <p className="text-xs text-subtle" title={definition.originDetail}>{t('reports.origin.seeded', { source: sourceTitle(definition.originSource, sources, definition.originTitle) })}</p>
        )}
        {tab === 'report' && (
          <div role="tabpanel" aria-labelledby="tab-report" className="space-y-4">
            {definition.parameters.length > 0 && (
              <form
                aria-label={t('reports.viewer.parameters')}
                onSubmit={e => { e.preventDefault(); void execute(values); }}
                className="bg-surface border border-border rounded-xl p-4 space-y-3"
              >
                <ParameterForm parameters={definition.parameters} values={values} onChange={setValues} problems={problems} loadedOptions={loadedOptions} />
                <div className="flex items-center gap-3">
                  <button type="submit" className={PRIMARY_BUTTON} disabled={invalid || running || !can.run}>{running ? <span className="inline-flex items-center gap-1.5"><Spinner size={12} />{t('reports.viewer.running')}</span> : t('reports.viewer.run')}</button>
                  {definition.origin === 'code' && <span className="text-xs text-subtle">{t('reports.origin.codeHint')}</span>}
                </div>
              </form>
            )}
            {definition.parameters.length === 0 && (
              <div className="flex items-center gap-3">
                <button type="button" className={PRIMARY_BUTTON} disabled={running || !can.run} onClick={() => void execute(values)}>{running ? t('reports.viewer.running') : t('reports.viewer.run')}</button>
              </div>
            )}
            {storedRun && run && (
              <Alert tone="info" action={<button type="button" className={BUTTON} onClick={() => void execute(values)}>{t('reports.viewer.runAgain')}</button>}>
                {t('reports.viewer.storedRun', { time: new Date(run.startedAt).toLocaleString() })}
              </Alert>
            )}
            {error && <Alert action={<button type="button" className={BUTTON} onClick={() => void execute(values)}>{t('reports.retry')}</button>}>{error}</Alert>}
            {run && !rowsMissing && (
              <>
                {run.status !== 'completed' && <Alert tone="warning">{run.status === 'failed' ? t('reports.viewer.failed') : t('reports.viewer.partial')}</Alert>}
                <div className={running ? 'opacity-60 transition-opacity' : 'transition-opacity'} aria-busy={running}>
                  <BlockGrid
                    definition={definition}
                    run={run}
                    isPinned={blockId => isPinned(pins, id, blockId)}
                    onTogglePin={togglePinned}
                    blockActions={block => {
                      const formats = offeredFormats(caps).filter(f => BLOCK_FORMATS.includes(f.format));
                      if (!can.run || block.type !== 'chart' || formats.length === 0) return null;
                      return <ExportMenu formats={formats} timeoutSeconds={caps.timeoutSeconds} label={t('reports.export.chart')} path={format => exportPath(id, exportQuery(format, requestParams, timeZone, { block: block.id }))} fallbackName={format => `${id}-${block.id}.${format}`} />;
                    }}
                  />
                </div>
                <p className="text-[11px] text-subtle">{t('reports.viewer.ranAt', { time: new Date(run.startedAt).toLocaleString(), duration: Math.round(run.duration) })}</p>
              </>
            )}
            {rowsMissing && <Alert tone="warning">{t('reports.viewer.rowsNotKept')}</Alert>}
            {!run && running && <div role="status" className="text-sm text-subtle flex items-center gap-2"><Spinner size={14} />{t('reports.viewer.running')}</div>}
          </div>
        )}
        {tab === 'runs' && (
          <div role="tabpanel" aria-labelledby="tab-runs">
            <RunsTab
              reportId={id}
              formats={offeredFormats(caps)}
              timeoutSeconds={caps.timeoutSeconds}
              canExport={can.run}
              onOpen={r => go(`/${encodeURIComponent(id)}?run=${encodeURIComponent(r.id)}`)}
              refreshKey={run?.id}
            />
          </div>
        )}
        {tab === 'schedules' && showSchedules && (
          <div role="tabpanel" aria-labelledby="tab-schedules">
            <SchedulesTab definition={definition} caps={caps} onChanged={onChanged} />
          </div>
        )}
      </div>
      {dialog}
    </>
  );
}

