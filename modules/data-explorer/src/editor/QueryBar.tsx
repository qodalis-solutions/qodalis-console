import { Badge, Select, Spinner, SplitButton, shortcutLabel } from '@qodalis/console-kit';
import type { DataExplorerSource } from '../api';
import { capabilitiesOf } from '../capabilities';
import { useI18n } from '../i18n';
import { useElapsedText } from '../run/useElapsedText';
import type { RunState } from '../run/useRun';
import { BUTTON, PRIMARY_BUTTON } from '../ui';

export interface QueryBarProps {
  tabId: string;
  source: DataExplorerSource;
  /** The tab's text is empty. */
  empty: boolean;
  /** The editor has a selection: Run says so and runs only it. */
  hasSelection: boolean;
  /** Why Run is blocked (a parameter is invalid), or empty. */
  blockedReason: string;
  run: RunState | undefined;
  explaining: boolean;
  onRun: () => void;
  onCancel: () => void;
  onExplain: () => void;
  onFormat: () => void;
  /** Save (a form for a new query, the saved query itself for one that came from the Saved list). */
  onSave: () => void;
  /** Save as a new query. */
  onSaveAs: () => void;
  /** The template's query replaces the text. */
  onTemplate: (query: string) => void;
  /** The Parameters toggle (a source that supports parameters); undefined: no toggle. */
  parameters?: {
    count: number;
    /** A parameter of the text has no value. */
    missing: boolean;
    open: boolean;
    onToggle: () => void;
    /** Shows the one-time hint on the toggle. */
    hint: boolean;
    onDismissHint: () => void;
  };
}

/**
 * Under the editor: Run (Cancel, or "Stop waiting" when the source can only stop the request, while it runs, with the
 * time), Explain when the source can, Format, Save (with Save as), the source's templates and the run shortcut.
 */
export default function QueryBar({ tabId, source, empty, hasSelection, blockedReason, run, explaining, onRun, onCancel, onExplain, onFormat, onSave, onSaveAs, onTemplate, parameters }: QueryBarProps) {
  const { t } = useI18n();
  const caps = capabilitiesOf(source);
  const running = run?.status === 'running';
  const elapsed = useElapsedText(run);
  const templates = source.templates ?? [];
  const reasonId = `${tabId}-run-reason`;
  return (
    <div className="flex flex-wrap items-center gap-2 min-w-0">
      {templates.length > 0 && (
        <Select
          label={t('dataExplorer.templates')}
          placeholder={t('dataExplorer.pickTemplate')}
          options={templates.map(tp => ({ value: tp.name, label: tp.name, description: tp.description }))}
          // A picker of starting points: it fills the editor and shows no value of its own
          value={null}
          onChange={name => {
            const template = templates.find(tp => tp.name === name);
            if (template) onTemplate(template.query);
          }}
          className="sm:max-w-[14rem]"
        />
      )}
      {running ? (
        <>
          <button type="button" onClick={onCancel} className={BUTTON}>
            {caps.cancel === 'request' ? t('editor.stopWaiting') : t('editor.cancel')}
          </button>
          <span role="timer" aria-label={t('dataExplorer.running')} className="inline-flex items-center gap-1.5 text-xs text-muted tabular-nums">
            <Spinner size={12} />
            {elapsed}
          </span>
        </>
      ) : (
        <button
          type="button"
          onClick={onRun}
          disabled={empty || !!blockedReason}
          title={blockedReason || undefined}
          aria-describedby={blockedReason ? reasonId : undefined}
          className={PRIMARY_BUTTON}
        >
          {hasSelection ? t('editor.runSelection') : t('dataExplorer.run')}
        </button>
      )}
      {caps.explain && (
        <button type="button" onClick={onExplain} disabled={empty || explaining || !!blockedReason} className={BUTTON}>{t('editor.explain')}</button>
      )}
      <button type="button" onClick={onFormat} disabled={empty} className={BUTTON}>{t('editor.format')}</button>
      {parameters && (
        <span className="relative inline-flex">
          <button
            type="button"
            aria-pressed={parameters.open}
            aria-label={t('dataExplorer.parametersToggle')}
            aria-describedby={parameters.missing ? `${tabId}-params-missing` : undefined}
            onClick={parameters.onToggle}
            className={`${BUTTON} inline-flex items-center gap-1.5 ${parameters.open ? 'ring-1 ring-primary/60' : ''}`}
          >
            {t('dataExplorer.parameters')}
            {parameters.count > 0 && <Badge variant="neutral">{parameters.count}</Badge>}
            {parameters.missing && <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-warning" />}
          </button>
          {parameters.missing && <span id={`${tabId}-params-missing`} className="sr-only">{t('dataExplorer.parametersMissingBadge')}</span>}
          {parameters.hint && (
            <div role="note" className="absolute bottom-full right-0 mb-2 z-20 w-60 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover p-2.5 text-xs text-text shadow-lg">
              <p>{t('dataExplorer.parametersHintOnce')}</p>
              <button type="button" onClick={parameters.onDismissHint} className="mt-2 px-2 py-0.5 text-[11px] bg-control hover:bg-control-hover rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{t('dataExplorer.parametersHintDismiss')}</button>
            </div>
          )}
        </span>
      )}
      <SplitButton
        onClick={onSave}
        disabled={empty}
        menuLabel={t('saved.saveOptions')}
        items={[{ key: 'saveAs', label: t('saved.saveAs'), onSelect: onSaveAs }]}
      >
        {t('saved.save')}
      </SplitButton>
      {blockedReason && <span id={reasonId} className="text-xs text-error">{blockedReason}</span>}
      <span className="text-xs text-subtle">{t('editor.hintRun', { keys: shortcutLabel('Mod+Enter').join('+') })}</span>
    </div>
  );
}
