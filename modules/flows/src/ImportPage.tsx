import { useEffect, useMemo, useRef, useState } from 'react';
import { CodeEditor, DataTable, NoAccessState, PageHeader, useApi, useConsole } from '@qodalis/console-kit';
import { errorCode, errorMessage, importYaml, listFlows } from './api';
import { useFlowSchema } from './catalog';
import { MAX_YAML_BYTES, problemText, useYamlCheck, type CheckProblem } from './builder/useYamlCheck';
import { useI18n } from './i18n';
import type { FlowListItem, YamlProblem } from './types';
import type { Abilities } from './flowsView';
import { BUTTON, PRIMARY_BUTTON } from './ui';

const readText = (picked: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(picked);
  });

type Existing = Map<string, FlowListItem | null>;

/** The flows with exactly these names, looked up with the list's search (`q` matches name and title). */
function useExisting(names: string[], enabled: boolean): { existing: Existing; pending: boolean; failed: boolean } {
  const api = useApi();
  const key = names.join('\n');
  const [state, setState] = useState<{ key: string; existing: Existing; failed: boolean } | null>(null);
  useEffect(() => {
    if (!enabled || names.length === 0) return;
    let live = true;
    Promise.all(names.map(async name => {
      const page = await listFlows(api, { q: name, size: 100 });
      return [name, page.items.find(f => f.name === name) ?? null] as const;
    })).then(
      pairs => live && setState({ key, existing: new Map(pairs), failed: false }),
      () => live && setState({ key, existing: new Map(), failed: true }),
    );
    return () => {
      live = false;
    };
    // `names` is what `key` says
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key, enabled]);
  const current = state?.key === key ? state : null;
  return { existing: current?.existing ?? new Map(), pending: enabled && names.length > 0 && !current, failed: !!current?.failed };
}

/** `/x/flows/import`: paste YAML or JSON (or choose a file), see what it holds and what it would replace, import. */
export default function ImportPage({ can, go }: { can: Abilities; go: (to: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const schema = useFlowSchema(can.edit);
  const [text, setText] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const [importing, setImporting] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<{ text: string; errors: CheckProblem[] } | null>(null);
  const [reveal, setReveal] = useState<{ line: number; column: number; key: number } | undefined>(undefined);
  const file = useRef<HTMLInputElement>(null);

  const check = useYamlCheck(text, { enabled: can.edit });
  const flows = check.result && check.errors.length === 0 ? check.result.flows : [];
  const names = useMemo(() => [...new Set(flows.map(f => f.name))], [flows]);
  const { existing, pending, failed } = useExisting(names, flows.length > 0);

  if (!can.edit) return <NoAccessState permission="flows:edit" />;

  const rows = flows.map(f => ({ ...f, found: existing.get(f.name) ?? null }));
  const anyExisting = rows.some(r => r.found);
  const blockedByCode = rows.some(r => r.found?.origin === 'code');
  const blockedByName = anyExisting && !overwrite;
  const problems = [...check.errors, ...(serverErrors?.text === text ? serverErrors.errors : [])];
  const importOff = importing || check.checking || pending || problems.length > 0 || flows.length === 0 || blockedByCode || blockedByName || !!check.failure;

  const choose = async (picked: File | undefined) => {
    if (!picked) return;
    if (picked.size > MAX_YAML_BYTES) {
      setRefused(problemText({ code: 'too_large', message: '' }, t));
      return;
    }
    try {
      setRefused(null);
      setText(await readText(picked));
      setOverwrite(false);
    } catch {
      setRefused(t('flows.import.readFailed'));
    }
  };

  const submit = async () => {
    setImporting(true);
    setRefused(null);
    try {
      const res = await importYaml(api, text, overwrite);
      const done = res?.flows ?? [];
      notify(t('flows.import.done', { count: done.length }), 'success');
      go(done.length === 1 ? `/${encodeURIComponent(done[0].id)}` : '/');
    } catch (err) {
      const code = errorCode(err);
      const body = (err as { body?: { errors?: YamlProblem[]; name?: string; flow?: string } }).body;
      if (code === 'invalid_yaml') {
        setServerErrors({ text, errors: (body?.errors ?? []).map(p => ({ line: p.line, column: p.column, code: p.code, field: p.field, message: problemText(p, t) })) });
        setRefused(t('flows.import.error.invalid_yaml'));
      } else if (code === 'name_taken' || code === 'code_flow') {
        const named = body?.name ?? body?.flow ?? rows.find(r => (code === 'code_flow' ? r.found?.origin === 'code' : r.found))?.name ?? '';
        setRefused(t(`flows.import.error.${code}`, { name: named }));
      } else {
        setRefused(errorMessage(err));
      }
    } finally {
      setImporting(false);
    }
  };

  const status = (row: (typeof rows)[number]) => (row.found ? (row.found.origin === 'code' ? t('flows.import.status.code') : overwrite ? t('flows.import.status.replaces', { name: row.found.name }) : t('flows.import.status.exists')) : t('flows.import.status.new'));

  return (
    <>
      <PageHeader title={t('flows.import.title')} subtitle={t('flows.import.intro')} />
      <div className="p-4 sm:p-6 space-y-3 max-w-5xl">
        <div className="flex flex-wrap gap-2">
          <input ref={file} type="file" accept=".yaml,.yml,.json" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="import-file" onChange={e => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className={BUTTON} onClick={() => file.current?.click()}>{t('flows.import.chooseFile')}</button>
        </div>
        <CodeEditor language="yaml" label={t('flows.import.label')} value={text} onChange={v => { setText(v); setRefused(null); }} errors={problems} schema={schema ?? undefined} undoableValue minHeight="18rem" revealLine={reveal} />
        <p role="status" className={`text-xs ${problems.length > 0 ? 'text-error' : 'text-muted'}`}>
          {check.checking ? t('flows.code.checking') : text.trim() === '' ? t('flows.import.empty') : problems.length > 0 ? t('flows.code.problems', { count: problems.length }) : t('flows.code.ok')}
        </p>
        {refused && <p role="alert" className="text-xs text-error">{refused}</p>}
        {failed && <p role="alert" className="text-xs text-error">{t('flows.import.lookupFailed')}</p>}
        {problems.length > 0 && (
          <ul aria-label={t('flows.builder.problems')} className="rounded-xl border border-border bg-surface p-2 space-y-0.5">
            {problems.map((p, i) => (
              <li key={i}>
                <button type="button" onClick={() => setReveal(r => ({ line: p.line, column: p.column, key: (r?.key ?? 0) + 1 }))} className="w-full text-left text-xs rounded px-2 py-1 hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
                  <span className="font-mono text-muted">{p.line}:{p.column}</span> <span className="text-text">{p.message}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {rows.length > 0 && (
          <div role="region" aria-label={t('flows.import.summary')}>
            <DataTable
              data={rows}
              keyExtractor={r => r.name}
              columns={[
                { key: 'name', header: t('flows.import.col.name'), render: r => <span className="font-mono text-xs">{r.name}</span> },
                { key: 'title', header: t('flows.import.col.title'), render: r => r.title ?? r.name },
                { key: 'status', header: t('flows.import.col.status'), render: r => status(r) },
              ]}
            />
          </div>
        )}
        {anyExisting && (
          <label className="flex items-center gap-2 text-xs text-text">
            <input type="checkbox" checked={overwrite} onChange={e => setOverwrite(e.target.checked)} />
            {t('flows.import.overwrite')}
          </label>
        )}
        <div className="flex gap-2">
          <button type="button" className={PRIMARY_BUTTON} disabled={importOff} onClick={() => void submit()}>{t('flows.import.submit')}</button>
          <button type="button" className={BUTTON} onClick={() => go('/')}>{t('flows.cancel')}</button>
        </div>
      </div>
    </>
  );
}
