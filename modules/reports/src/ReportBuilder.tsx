import { useMemo, useRef, useState } from 'react';
import { CreatableSelect, ErrorState, NoAccessState, PageHeader, PermissionSelect, Skeleton, SkeletonGroup, errorText, useApi, useAsync, useConsole, type ApiError } from '@qodalis/console-kit';
import { createReport, getCategories, duplicateReport, getReport, getSources, previewReport, saveBlob, updateReport, upgradeDefinition, type ReportBlock, type ReportDataset, type ReportDefinition, type ReportRun, type ReportsCapabilities, type SourceCatalog } from './api';
import BlockGrid from './BlockGrid';
import BlocksEditor from './BlocksEditor';
import DatasetEditor, { type DatasetPreview } from './DatasetEditor';
import { useI18n, type MessageKey } from './i18n';
import ParameterForm from './ParameterForm';
import ParametersEditor from './ParametersEditor';
import {
  browserTimeZone, defaultValues, newDataset, newDefinition, outputNames, paramProblems, toRequestParams, validateDefinition,
  type Abilities, type DefinitionProblem, type ParamValues,
} from './reportsView';
import { Alert, BUTTON, Field, INPUT, PRIMARY_BUTTON, TEXTAREA } from './ui';

/** The server-owned fields of a definition, left out of an exported file. */
const SERVER_FIELDS = ['origin', 'version', 'createdAt', 'updatedAt', 'updatedBy', 'favorite'] as const;
const stripServer = (def: ReportDefinition): Record<string, unknown> => {
  const copy: Record<string, unknown> = { ...def };
  for (const key of SERVER_FIELDS) delete copy[key];
  return copy;
};

/** Outer: loads the report being edited (or starts an empty one). */
export default function ReportBuilder({ id, can, caps, go }: { id: string | null; can: Abilities; caps: ReportsCapabilities; go: (to: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const def = useAsync(async () => (id ? await getReport(api, id) : newDefinition()), [api, id]);
  if (!can.write) return <div className="p-4 sm:p-6"><NoAccessState permission="reports:write" /></div>;
  if (def.loading && !def.data) {
    return (
      <SkeletonGroup label={t('reports.loading')} className="p-4 sm:p-6 space-y-3">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-40 w-full" />
      </SkeletonGroup>
    );
  }
  if (!def.data) return <div className="p-4 sm:p-6"><ErrorState title={t('reports.viewer.loadFailed')} error={def.error} onRetry={def.refetch} /></div>;
  if (def.data.origin === 'code') {
    return (
      <div className="p-4 sm:p-6 space-y-3">
        <Alert tone="warning">{t('reports.builder.codeReport', { title: def.data.title })}</Alert>
        <div className="flex gap-2">
          <button type="button" className={BUTTON} onClick={() => go(`/${encodeURIComponent(def.data!.id)}`)}>{t('reports.back')}</button>
          <button
            type="button"
            className={PRIMARY_BUTTON}
            onClick={() => duplicateReport(api, def.data!.id).then(copy => go(`/${encodeURIComponent(copy.id)}/edit`), err => notify(errorText(err), 'error'))}
          >
            {t('reports.duplicate')}
          </button>
        </div>
      </div>
    );
  }
  return <BuilderBody key={def.data.id + (def.data.version ?? 0)} initial={def.data} isNew={!id} caps={caps} go={go} />;
}

function Section({ title, hint, children, actions }: { title: string; hint?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section aria-label={title} className="bg-surface border border-border rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-heading">{title}</h3>
          {hint && <p className="text-xs text-subtle">{hint}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

function BuilderBody({ initial, isNew, caps, go }: { initial: ReportDefinition; isNew: boolean; caps: ReportsCapabilities; go: (to: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const [draft, setDraft] = useState<ReportDefinition>(() => structuredClone(initial));
  const [version, setVersion] = useState(initial.version);
  const timeZone = useMemo(() => browserTimeZone(), []);
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [serverProblem, setServerProblem] = useState<string | null>(null);
  const [previewValues, setPreviewValues] = useState<ParamValues>({});
  const [previews, setPreviews] = useState<Record<string, DatasetPreview>>({});
  const [whole, setWhole] = useState<{ loading: boolean; run?: ReportRun; error?: string }>({ loading: false });
  const file = useRef<HTMLInputElement>(null);
  const categories = useAsync(() => getCategories(api).catch(() => [] as string[]), [api]);
  const sources = useAsync(async () => (await getSources(api).catch(() => ({ providers: [], sources: [] }) as SourceCatalog)), [api]);

  const update = (patch: Partial<ReportDefinition>) => setDraft(d => ({ ...d, ...patch }));
  const problems = useMemo(() => validateDefinition(draft, { isNew }), [draft, isNew]);
  const text = (p: DefinitionProblem | undefined) => (p ? t(`reports.problem.${p.code}` as MessageKey, { detail: p.detail ?? '' }) : null);
  const at = (path: string) => text(problems.find(p => p.path === path));
  const values = useMemo<ParamValues>(() => ({ ...defaultValues(draft.parameters), ...previewValues }), [draft.parameters, previewValues]);
  const valueProblems = paramProblems(draft.parameters, values);
  const sourceList = sources.data?.sources ?? [];
  const providerList = sources.data?.providers ?? [];
  const canBuild = caps.builder && sourceList.some(s => s.capabilities.builder);

  const previewDefinition = (extra: Partial<ReportDefinition>) => ({ ...stripServer(draft), id: draft.id || 'preview', title: draft.title || 'Preview', ...extra });

  const previewDataset = async (dataset: ReportDataset) => {
    setPreviews(p => ({ ...p, [dataset.id]: { loading: true, columns: [], rows: [], rowCount: 0, truncated: false } }));
    try {
      const run = await previewReport(
        api,
        previewDefinition({ datasets: [dataset], blocks: [{ id: 'preview', type: 'table', dataset: dataset.id }] }),
        toRequestParams(draft.parameters, values),
        timeZone,
        200,
      );
      const result = run.datasets[dataset.id];
      setPreviews(p => ({
        ...p,
        [dataset.id]: { loading: false, columns: result?.columns ?? [], rows: result?.rows ?? [], rowCount: result?.rowCount ?? 0, truncated: !!result?.truncated, error: result?.error?.message },
      }));
    } catch (err) {
      setPreviews(p => ({ ...p, [dataset.id]: { loading: false, columns: [], rows: [], rowCount: 0, truncated: false, error: errorText(err) } }));
    }
  };

  const previewWhole = async () => {
    setWhole({ loading: true });
    try {
      setWhole({ loading: false, run: await previewReport(api, previewDefinition({}), toRequestParams(draft.parameters, values), timeZone, 200) });
    } catch (err) {
      setWhole({ loading: false, error: errorText(err) });
    }
  };

  const knownColumns = (datasetId: string): string[] => {
    const preview = previews[datasetId];
    if (preview && preview.columns.length) return preview.columns.map(c => c.key);
    const fromRun = whole.run?.datasets[datasetId]?.columns;
    if (fromRun?.length) return fromRun.map(c => c.key);
    const source = draft.datasets.find(d => d.id === datasetId)?.source;
    return source?.model ? outputNames(source.model) : [];
  };

  const save = async () => {
    if (problems.length > 0) return;
    setSaving(true);
    setServerProblem(null);
    try {
      const body: ReportDefinition = isNew ? { ...draft } : { ...draft, version };
      const saved = isNew ? await createReport(api, body) : await updateReport(api, draft.id, body);
      notify(t('reports.builder.saved', { title: saved.title }), 'success');
      go(`/${encodeURIComponent(saved.id)}`);
    } catch (err) {
      const e = err as ApiError;
      const code = (e.body as { code?: string } | undefined)?.code;
      if (e.status === 409 && code === 'stale_version') setStale(true);
      else if (e.status === 409 && code === 'id_taken') setServerProblem(t('reports.problem.idTaken'));
      else setServerProblem(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const reload = async (keepEdits: boolean) => {
    try {
      const fresh = await getReport(api, draft.id);
      if (!keepEdits) {
        setDraft(structuredClone(fresh));
        setPreviews({});
        setWhole({ loading: false });
      }
      setVersion(fresh.version);
      setStale(false);
    } catch (err) {
      notify(errorText(err), 'error');
    }
  };

  const exportJson = () => saveBlob(new Blob([JSON.stringify(stripServer(draft), null, 2)], { type: 'application/json' }), `${draft.id || 'report'}.json`);
  const importJson = async (picked: File | undefined) => {
    if (!picked) return;
    try {
      const parsed = JSON.parse(await picked.text()) as Partial<ReportDefinition>;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.blocks)) throw new Error('shape');
      setDraft(d => ({ ...newDefinition(), ...parsed, id: isNew ? (parsed.id ?? '') : d.id, parameters: parsed.parameters ?? [], datasets: upgradeDefinition({ datasets: parsed.datasets ?? [] }).datasets, blocks: parsed.blocks ?? [], title: parsed.title ?? d.title, origin: d.origin, version: d.version }));
      setPreviews({});
      setWhole({ loading: false });
      notify(t('reports.builder.imported'), 'success');
    } catch {
      notify(t('reports.import.invalidJson'), 'error');
    }
  };

  const addDataset = (kind: 'query' | 'builder') => {
    const candidates = sourceList.filter(s => (kind === 'builder' ? s.capabilities.builder : s.capabilities.query));
    const pick = candidates.find(s => (s.language ?? '').toLowerCase() === 'sql') ?? candidates[0];
    const base = newDataset(draft.datasets, pick?.provider ?? '', pick?.id ?? '');
    const dataset: ReportDataset = kind === 'builder' ? { ...base, source: { provider: base.source.provider, source: base.source.source, model: { from: { table: '', alias: 't0' }, columns: [] } } } : base;
    update({ datasets: [...draft.datasets, dataset] });
  };

  const reason = problems.slice(0, 3).map(p => `${p.path}: ${text(p)}`).join(' · ');

  return (
    <>
      <PageHeader
        title={isNew ? t('reports.builder.newTitle') : t('reports.builder.editTitle', { title: initial.title })}
        actions={
          <>
            <button type="button" className={BUTTON} onClick={() => go(isNew ? '/' : `/${encodeURIComponent(draft.id)}`)}>{t('reports.cancel')}</button>
            <button type="button" className={BUTTON} onClick={() => file.current?.click()}>{t('reports.builder.importJson')}</button>
            <input ref={file} type="file" accept="application/json,.json" aria-label={t('reports.builder.importJson')} className="hidden" onChange={e => { void importJson(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" className={BUTTON} onClick={exportJson}>{t('reports.builder.exportJson')}</button>
            <button type="button" className={PRIMARY_BUTTON} disabled={problems.length > 0 || saving || stale} title={problems.length > 0 ? reason : undefined} aria-describedby={problems.length > 0 ? 'builder-problems' : undefined} onClick={() => void save()}>
              {saving ? t('reports.saving') : t('reports.save')}
            </button>
          </>
        }
      />
      <div className="p-4 sm:p-6 space-y-4">
        {stale && (
          <Alert
            tone="warning"
            action={
              <span className="flex gap-2">
                <button type="button" className={BUTTON} onClick={() => void reload(false)}>{t('reports.builder.reload')}</button>
                <button type="button" className={BUTTON} onClick={() => void reload(true)}>{t('reports.builder.keepMine')}</button>
              </span>
            }
          >
            {t('reports.builder.stale')}
          </Alert>
        )}
        {serverProblem && <Alert>{serverProblem}</Alert>}
        {problems.length > 0 && (
          <div id="builder-problems" role="status" aria-label={t('reports.builder.problems')} className="rounded-lg border border-border bg-control px-3 py-2 text-xs text-muted space-y-0.5" data-testid="builder-problems">
            <div className="font-medium text-text">{t('reports.builder.problems')}</div>
            <ul className="list-disc pl-4">
              {problems.map(p => <li key={`${p.path}:${p.code}`}><span className="font-mono">{p.path}</span> — {text(p)}</li>)}
            </ul>
          </div>
        )}

        <Section title={t('reports.builder.details')}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field id="rb-id" label={`${t('reports.builder.id')} *`} hint={isNew ? t('reports.builder.idHint') : undefined} error={isNew && draft.id ? at('id') : null}>
              <input id="rb-id" value={draft.id} disabled={!isNew} onChange={e => update({ id: e.target.value })} aria-invalid={isNew && !!at('id')} className={`${INPUT} font-mono`} />
            </Field>
            <Field id="rb-title" label={`${t('reports.builder.title')} *`}>
              <input id="rb-title" value={draft.title} onChange={e => update({ title: e.target.value })} aria-invalid={!draft.title.trim()} className={INPUT} />
            </Field>
            <Field id="rb-category" label={t('reports.builder.category')}>
              <CreatableSelect id="rb-category" size="md" width="full" existing={categories.data ?? []} value={draft.category ?? ''} onChange={value => update({ category: value || undefined })} />
            </Field>
            <Field id="rb-icon" label={t('reports.builder.icon')}>
              <input id="rb-icon" value={draft.icon ?? ''} onChange={e => update({ icon: e.target.value || undefined })} className={INPUT} />
            </Field>
            <Field id="rb-permission" label={t('reports.builder.requiredPermission')} hint={t('reports.builder.requiredPermissionHint')}>
              <PermissionSelect id="rb-permission" all size="md" width="full" value={draft.requiredPermission || null} onChange={value => update({ requiredPermission: value || undefined })} />
            </Field>
          </div>
          <Field id="rb-description" label={t('reports.builder.description')}>
            <textarea id="rb-description" rows={2} value={draft.description ?? ''} onChange={e => update({ description: e.target.value || undefined })} className={TEXTAREA} />
          </Field>
        </Section>

        <Section title={t('reports.builder.parameters')}>
          <ParametersEditor parameters={draft.parameters} onChange={parameters => update({ parameters })} problems={problems} text={text} />
        </Section>

        <Section
          title={t('reports.builder.datasets')}
          actions={
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BUTTON} onClick={() => addDataset('query')}>{t('reports.builder.addDataset')}</button>
              <button type="button" className={BUTTON} disabled={!canBuild} title={!canBuild ? t('reports.dataset.noBuilder') : undefined} onClick={() => addDataset('builder')}>{t('reports.builder.addVisualDataset')}</button>
            </div>
          }
        >
          {draft.parameters.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer text-muted">{t('reports.builder.previewParameters')}</summary>
              <div className="pt-2"><ParameterForm parameters={draft.parameters} values={values} onChange={setPreviewValues} problems={valueProblems} /></div>
            </details>
          )}
          {draft.datasets.length === 0 && <p className="text-xs text-subtle">{t('reports.builder.noDatasets')}</p>}
          {draft.datasets.map((d, i) => (
            <DatasetEditor
              key={i}
              dataset={d}
              index={i}
              draft={draft}
              providers={providerList}
              sources={sourceList}
              builderEnabled={caps.builder}
              onChange={next => update({ datasets: draft.datasets.map((x, k) => (k === i ? next : x)) })}
              onAddParameters={added => update({ parameters: [...draft.parameters, ...added.filter(a => !draft.parameters.some(p => p.key === a.key))] })}
              onRemove={() => update({ datasets: draft.datasets.filter((_, k) => k !== i) })}
              preview={previews[d.id]}
              onPreview={() => void previewDataset(d)}
              problems={problems}
              text={text}
            />
          ))}
        </Section>

        <Section title={t('reports.builder.blocks')}>
          {at('blocks') && <p role="alert" className="text-xs text-error">{at('blocks')}</p>}
          <BlocksEditor draft={draft} blocks={draft.blocks} onChange={(blocks: ReportBlock[]) => update({ blocks })} knownColumns={knownColumns} problems={problems} text={text} />
        </Section>

        <Section
          title={t('reports.builder.preview')}
          actions={<button type="button" className={BUTTON} disabled={whole.loading || problems.length > 0 || Object.keys(valueProblems).length > 0} onClick={() => void previewWhole()}>{whole.loading ? t('reports.viewer.running') : t('reports.builder.refreshPreview')}</button>}
        >
          {whole.error && <Alert>{whole.error}</Alert>}
          {whole.run && <BlockGrid definition={draft} run={whole.run} />}
          {!whole.run && !whole.error && <p className="text-xs text-subtle">{t('reports.builder.previewHint')}</p>}
        </Section>
      </div>
    </>
  );
}
