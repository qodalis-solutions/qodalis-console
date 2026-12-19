import { useEffect, useState } from 'react';
import { ErrorBoundary, Skeleton, useApi, useAsync, useConsole } from '@qodalis/console-kit';
import { getReport, runReport, type ReportBlock, type ReportDefinition, type ReportRun } from './api';
import BlockGrid from './BlockGrid';
import { useI18n } from './i18n';
import { browserTimeZone, paramProblems, paramsToQuery, readPins, valuesFromRequest, writePins, type Pin } from './reportsView';
import { Alert } from './ui';

interface Group {
  key: string;
  reportId: string;
  params: Record<string, unknown>;
  blockIds: string[];
}

/** One run per report and parameter set: the pinned blocks of the same run share it. */
export function groupPins(pins: Pin[]): Group[] {
  const groups = new Map<string, Group>();
  for (const pin of pins) {
    const key = `${pin.reportId}\n${JSON.stringify(pin.params)}`;
    const group = groups.get(key) ?? { key, reportId: pin.reportId, params: pin.params, blockIds: [] };
    group.blockIds.push(pin.blockId);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function PinnedGroup({ group, onUnpin }: { group: Group; onUnpin: (reportId: string, blockId: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { navigate } = useConsole();
  const state = useAsync(async (): Promise<{ definition: ReportDefinition; run: ReportRun }> => {
    const definition = await getReport(api, group.reportId);
    const run = await runReport(api, group.reportId, group.params, browserTimeZone());
    return { definition, run };
  }, [api, group.key]);

  if (state.loading && !state.data) return <Skeleton className="h-24 w-full" />;
  if (!state.data) return <Alert action={<button type="button" onClick={state.refetch} className="underline">{t('reports.retry')}</button>}>{t('reports.pin.loadFailed', { report: group.reportId, message: state.error ?? '' })}</Alert>;

  const { definition, run } = state.data;
  const blocks: ReportBlock[] = definition.blocks.filter(b => group.blockIds.includes(b.id)).map(b => ({ ...b, width: b.type === 'stat' ? 3 : 6, title: b.title ?? definition.title }));
  const missing = group.blockIds.filter(id => !definition.blocks.some(b => b.id === id));
  const values = valuesFromRequest(definition.parameters, group.params);
  const query = new URLSearchParams(paramsToQuery(definition.parameters, values)).toString();
  const invalid = Object.keys(paramProblems(definition.parameters, values)).length > 0;
  return (
    <div className="space-y-2">
      <button type="button" onClick={() => navigate(`/${encodeURIComponent(definition.id)}${query && !invalid ? `?${query}` : ''}`)} className="text-xs text-accent hover:underline">
        {t('reports.pin.open', { title: definition.title })}
      </button>
      <BlockGrid definition={{ blocks }} run={run} isPinned={() => true} onTogglePin={blockId => onUnpin(definition.id, blockId)} />
      {missing.map(id => (
        <Alert key={id} tone="warning" action={<button type="button" className="underline" onClick={() => onUnpin(definition.id, id)}>{t('reports.pin.unpin')}</button>}>
          {t('reports.pin.gone', { report: definition.title, block: id })}
        </Alert>
      ))}
    </div>
  );
}

/**
 * Overview card: the stat and chart blocks the signed-in person pinned from a report (kept per user in the browser's
 * local storage), each report run once with the parameters it was pinned with.
 */
export default function PinnedCard() {
  const { t } = useI18n();
  const { user, navigate } = useConsole();
  const [pins, setPins] = useState<Pin[]>(() => readPins(user.id));
  useEffect(() => {
    const reload = () => setPins(readPins(user.id));
    window.addEventListener('qcli-reports-pins', reload);
    window.addEventListener('storage', reload);
    return () => {
      window.removeEventListener('qcli-reports-pins', reload);
      window.removeEventListener('storage', reload);
    };
  }, [user.id]);

  const unpin = (reportId: string, blockId: string) => {
    const next = pins.filter(p => !(p.reportId === reportId && p.blockId === blockId));
    setPins(next);
    writePins(user.id, next);
  };

  return (
    <section aria-label={t('reports.title')} className="w-full space-y-3 bg-surface border border-border rounded-xl p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-heading">{t('reports.title')}</h3>
        <button type="button" onClick={() => navigate('/')} className="text-xs text-accent hover:underline">{t('reports.pin.openReports')}</button>
      </div>
      {pins.length === 0 ? (
        <p className="text-xs text-subtle">{t('reports.pin.empty')}</p>
      ) : (
        groupPins(pins).map(group => (
          <ErrorBoundary key={group.key} label={group.reportId}>
            <PinnedGroup group={group} onUnpin={unpin} />
          </ErrorBoundary>
        ))
      )}
    </section>
  );
}

