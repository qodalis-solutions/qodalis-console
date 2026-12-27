// The Raw (JSON) and Preview views of the parameters panel.
import { useEffect, useRef, useState } from 'react';
import { CodeEditor, Tooltip, copyText } from '@qodalis/console-kit';
import type { DataExplorerSource } from '../api';
import { executeBody } from '../api';
import { editorLanguageOf } from '../capabilities';
import { useI18n } from '../i18n';
import type { RunRequest } from '../parameters';
import { isMissing, type ParameterRow } from '../parameters';
import { previewDocument } from './rawParameters';
import { rawErrorText } from './rawMessages';
import type { RawState } from './useRawParameters';

const RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const SMALL_BUTTON = `px-2 py-0.5 text-[11px] bg-control hover:bg-control-hover text-text rounded-md transition-colors disabled:opacity-40 ${RING}`;

export function RawView({ raw, rows, names, fixedHeight, onRun }: { raw: RawState; rows: readonly ParameterRow[]; names: readonly string[]; fixedHeight: boolean; onRun: () => void }) {
  const { t } = useI18n();
  const error = rawErrorText(t, raw.parse);
  const unused = raw.applied?.unused ?? [];
  const absent = raw.applied?.absent ?? [];
  const missing = names.filter(n => isMissing({ ...(rows.find(r => r.name === n) ?? { name: n, type: 'auto', value: '' }) }));
  const note = (text: string, tone: string, role?: 'alert') => <p role={role} className={`text-xs break-words ${tone}`}>{text}</p>;
  return (
    <div className="px-3 pb-3 flex flex-col gap-2 min-h-0 flex-1 overflow-y-auto">
      <div className={fixedHeight ? 'h-40 shrink-0' : 'flex-1 min-h-[8rem] shrink-0'}>
        <CodeEditor language="json" fill value={raw.text} onChange={raw.edit} label={t('dataExplorer.rawLabel')} onRun={onRun} />
      </div>
      {error && note(error, 'text-error', 'alert')}
      {raw.applied?.unsupported.length ? note(t('dataExplorer.rawUnsupported', { names: raw.applied.unsupported.join(', ') }), 'text-error', 'alert') : null}
      {unused.length > 0 && note(t('dataExplorer.rawUnused', { names: unused.join(', ') }), 'text-warning')}
      {missing.length > 0 && !error && note(t('dataExplorer.rawMissing', { names: missing.join(', ') }), 'text-warning')}
      {absent.length > 0 && (
        <div>
          <Tooltip content={() => <p className="max-w-[18rem] text-xs text-text whitespace-normal">{t('dataExplorer.rawAddMissingHint')}</p>}>
            {describedBy => <button type="button" aria-describedby={describedBy} onClick={raw.addMissing} className={SMALL_BUTTON}>{t('dataExplorer.rawAddMissing')}</button>}
          </Tooltip>
        </div>
      )}
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      aria-label={label}
      className={SMALL_BUTTON}
      onClick={() => {
        void copyText(text).then(ok => {
          if (!ok) return;
          setDone(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? t('dataExplorer.previewCopied') : t('dataExplorer.previewCopy')}
    </button>
  );
}

/** What Run would send for the text and the values: the statement and the parameters of the request body, live. */
export function PreviewView({ source, request, rewritten, selection, fixedHeight }: { source: DataExplorerSource; request: RunRequest; /** The statement is not as written: `:name` went out as `@name`. */ rewritten: boolean; selection: boolean; fixedHeight: boolean }) {
  const { t } = useI18n();
  const body = executeBody(source.name, request.query, request.parameters, request.parameterTypes);
  const notes = [
    ...request.missing.map(name => t('dataExplorer.parameterNoValue', { name })),
    ...request.invalid.map(p => t('dataExplorer.parameterNote', { name: p.name, problem: t(`dataExplorer.${p.problem}`, { item: p.item ?? '' }) })),
  ];
  const parameters = previewDocument(body.parameters as Record<string, unknown> | undefined, notes);
  const types = previewDocument(body.parameterTypes as Record<string, unknown> | undefined, []);
  const blocked = [...request.missing, ...request.invalid.map(p => p.name)];
  const section = (title: string, text: string, language: 'json' | ReturnType<typeof editorLanguageOf>, copyLabel: string) => (
    <div className="flex flex-col gap-1 shrink-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-medium text-muted">{title}</h3>
        <CopyButton text={text} label={copyLabel} />
      </div>
      <div className={fixedHeight ? 'h-28' : 'h-32'}>
        <CodeEditor language={language} fill readOnly value={text} onChange={() => {}} label={title} />
      </div>
    </div>
  );
  return (
    <div className="px-3 pb-3 flex flex-col gap-2 min-h-0 flex-1 overflow-y-auto">
      <p className="text-xs text-subtle">{selection ? t('dataExplorer.previewRunsSelection') : t('dataExplorer.previewRunsAll')}</p>
      {rewritten && <p className="text-xs text-subtle">{t('dataExplorer.previewRewritten')}</p>}
      {blocked.length > 0 && <p role="status" className="text-xs text-warning">{t('dataExplorer.previewNotSent', { names: blocked.join(', ') })}</p>}
      {section(t('dataExplorer.previewStatement'), String(body.query), editorLanguageOf(source), t('dataExplorer.previewCopyStatement'))}
      {section(t('dataExplorer.previewParameters'), parameters, 'json', t('dataExplorer.previewCopyParameters'))}
      {body.parameterTypes !== undefined && section(t('dataExplorer.previewTypes'), types, 'json', t('dataExplorer.previewCopyTypes'))}
    </div>
  );
}
