import { useEffect, useRef, useState } from 'react';
import { Pagination, SubmitButton, custom, pageCount, pageSlice, required, useForm, useFormErrorText } from '@qodalis/console-kit';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import Badge from '../../components/Badge';
import Select from '../../components/Select';
import { useI18n } from '../../i18n';
import { useRestart } from '../../context/RestartContext';
import { configRestartId } from '../../api/restart';
import type { ConfigEntry, ConfigEntryType, ConfigProviderStorage, ConfigSection } from '../../types';
import ConfigInput from './ConfigInput';
import { sourceText } from './configSource';
import type { ConfigEditor } from './configEditors';
import { CONFIG_KEY, FREE_KEY_TYPES, displayValue, editChange, entryMatches, isChange, isMissing, sameValue, visibleEntries, type Edit, type ValueProblem } from './configValue';
import { groupRuns, layoutEntries } from './configLayout';

export interface ConfigSectionCardProps {
  providerId: string;
  /** The provider accepts changes at all. */
  writable: boolean;
  /** Where the provider reads from; names the entries' file source when it is the host's configuration. */
  storage?: ConfigProviderStorage;
  section: ConfigSection;
  /** The section a link pointed at (`?section=`): scrolled into view once and outlined. */
  highlighted?: boolean;
  /** Free keys added in the Console and not saved yet. */
  added: ConfigEntry[];
  edits: Record<string, Edit>;
  /** The server's messages per key from the last save. */
  serverErrors: Record<string, string>;
  query: string;
  saving: boolean;
  /** The section changed on the server while it had unsaved edits. */
  stale: boolean;
  /** The last save of this section hit a newer version (409). */
  conflict: boolean;
  editors: ReadonlyMap<string, ConfigEditor>;
  onEdit: (key: string, edit: Edit | undefined) => void;
  onAddKey: (entry: ConfigEntry) => void;
  onReload: () => void;
}

function problemText(t: ReturnType<typeof useI18n>['t'], problem: ValueProblem) {
  return t(problem.key, problem.params);
}

/** A section of a provider: its entries (only those matching the search), badges, inputs and free keys. */
export default function ConfigSectionCard(props: ConfigSectionCardProps) {
  const { providerId, writable, storage, section, highlighted = false, added, edits, serverErrors, query, saving, stale, conflict, editors, onEdit, onAddKey, onReload } = props;
  const { t } = useI18n();
  const { isPending } = useRestart();
  const sectionWritable = writable && section.mutable;
  // Settings whose `visibleWhen` does not hold are left out (and not required); the rest by group, required first
  const visible = visibleEntries([...section.entries, ...added], edits);
  const matching = visible.filter(e => entryMatches(e, query));
  const { main, advanced } = layoutEntries(matching);
  const searching = query.trim() !== '';
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [, setFocusTick] = useState(0);
  const pendingFocus = useRef<string | null>(null);
  // A search, a server error or a missing required setting inside Advanced opens it: nothing hides what needs attention
  const advancedForced = searching || advanced.some(e => serverErrors[e.key] !== undefined || isMissing(e, edits[e.key]));
  const showAdvanced = advanced.length > 0 && (advancedOpen || advancedForced);
  const entries = showAdvanced ? [...main, ...advanced] : main;
  const missing = visible.filter(e => sectionWritable && e.mutable && isMissing(e, edits[e.key]));
  const hasKeys = section.entries.some(e => e.label && e.label !== e.key);
  const declared = new Set(section.entries.map(e => e.key));
  // A long section shows its entries a page at a time (`<provider>.<section>.page` in the URL); a new search starts on the
  // first page, a key just added is shown on the last one
  const paging = useSearchPaging({ prefix: `${providerId}.${section.id}.` });
  useClampSearchPage(paging, entries.length);
  const lastQuery = useRef(query);
  const lastAdded = useRef(added.length);
  const { page, pageSize, setPage } = paging;
  useEffect(() => {
    if (lastQuery.current !== query) {
      lastQuery.current = query;
      if (page > 0) setPage(0);
    }
    if (added.length > lastAdded.current) setPage(pageCount(entries.length, pageSize) - 1);
    lastAdded.current = added.length;
    // setPage is recreated every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, added.length]);
  const element = useRef<HTMLElement>(null);
  // A link of the "needed" band: show the setting (its page, Advanced), then focus its input once it is on screen
  useEffect(() => {
    const key = pendingFocus.current;
    if (!key) return;
    const row = element.current?.querySelector(`[data-config-key="${key}"]`);
    if (!row) return;
    pendingFocus.current = null;
    row.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    row.querySelector<HTMLElement>('[data-control] input:not([type=hidden]), [data-control] textarea, [data-control] [role=combobox], [data-control] button')?.focus();
  });
  function focusEntry(key: string) {
    const all = [...main, ...advanced];
    const index = all.findIndex(e => e.key === key);
    if (index < 0) return;
    const isAdvanced = index >= main.length;
    if (isAdvanced) setAdvancedOpen(true);
    setPage(Math.floor(index / pageSize));
    pendingFocus.current = key;
    setFocusTick(n => n + 1);
  }
  useEffect(() => {
    if (highlighted) element.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [highlighted]);

  return (
    <section
      ref={element}
      id={`cfg-section-${providerId}-${section.id}`}
      aria-labelledby={`cfg-${providerId}-${section.id}`}
      aria-current={highlighted ? 'location' : undefined}
      data-highlighted={highlighted || undefined}
      className={`bg-surface border rounded-xl overflow-hidden scroll-mt-4 ${highlighted ? 'border-primary ring-2 ring-primary/40' : 'border-border'}`}
    >
      <div className="px-4 sm:px-5 py-3 border-b border-border flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id={`cfg-${providerId}-${section.id}`} className="text-sm font-semibold text-heading">{section.title || section.id}</h3>
        {!sectionWritable && <Badge variant="neutral">{t('config.readOnly')}</Badge>}
        {hasKeys && (
          <label className="ml-auto flex items-center gap-1.5 text-xs text-muted cursor-pointer">
            <input type="checkbox" role="switch" className="h-3.5 w-3.5 accent-primary" checked={showKeys} onChange={e => setShowKeys(e.target.checked)} />
            {t('config.showKeys')}
          </label>
        )}
        {section.description && <p className="basis-full text-xs text-subtle">{section.description}</p>}
      </div>

      {stale && (
        <div role="status" className="px-4 sm:px-5 py-2 bg-warning/10 border-b border-warning/30 text-warning text-xs flex flex-wrap items-center gap-2">
          <span className="flex-1 min-w-[12rem]">{t('config.changedOnServer')}</span>
          <button type="button" onClick={onReload} className="px-2 py-1 rounded-md border border-warning/40 hover:bg-warning/10">{t('config.reload')}</button>
        </div>
      )}
      {conflict && (
        <div role="alert" className="px-4 sm:px-5 py-2 bg-error/[0.06] border-b border-error/30 text-error text-xs flex flex-wrap items-center gap-2">
          <span className="flex-1 min-w-[12rem]">{t('config.conflict')}</span>
          <button type="button" onClick={onReload} className="px-2 py-1 rounded-md border border-error/40 hover:bg-error/10">{t('config.reload')}</button>
        </div>
      )}

      {missing.length > 0 && (
        <div role="status" data-testid="needs-configuration" className="px-4 sm:px-5 py-2.5 bg-warning/10 border-b border-warning/30 text-warning text-xs space-y-1">
          <p className="font-medium">{t('config.needsBand', { count: missing.length })}</p>
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {missing.map(e => (
              <li key={e.key}>
                <button type="button" onClick={() => focusEntry(e.key)} className="underline underline-offset-2 hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded">
                  {e.label || e.key}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {entries.length === 0 && advanced.length === 0 && section.entries.length + added.length > 0 && (
        <div className="px-5 py-4 text-xs text-subtle">{t('config.noMatches')}</div>
      )}
      {section.entries.length + added.length === 0 && (
        <div className="px-5 py-4 text-xs text-subtle">{t('config.noEntries')}</div>
      )}

      <div className="divide-y divide-border">
        {groupRuns(pageSlice(entries, page, pageSize)).map(run => (
          <div key={run.group ?? '\u0000'} className="divide-y divide-border" {...(run.group ? { role: 'group', 'aria-label': run.group } : {})}>
            {run.group && <h4 className="px-4 sm:px-5 py-2 text-[11px] font-semibold uppercase tracking-wide text-subtle bg-control">{run.group}</h4>}
            {run.entries.map(entry => (
          <EntryRow
            key={entry.key}
            id={`cfg-${providerId}-${section.id}-${entry.key}`}
            entry={entry}
            storage={storage}
            editable={sectionWritable && entry.mutable}
            freeKey={section.allowCustomKeys && !entry.sensitive && entry.default === null}
            pendingRestart={entry.requiresRestart && isPending(configRestartId(providerId, section.id, entry.key))}
            isNew={added.includes(entry)}
            edit={edits[entry.key]}
            serverError={serverErrors[entry.key]}
            saving={saving}
            editors={editors}
            showKey={showKeys}
            onEdit={edit => onEdit(entry.key, edit)}
          />
            ))}
          </div>
        ))}
      </div>
      {advanced.length > 0 && (
        <div className="px-4 sm:px-5 py-2 border-t border-border">
          <button
            type="button"
            aria-expanded={showAdvanced}
            disabled={advancedForced}
            onClick={() => setAdvancedOpen(open => !open)}
            className="text-xs text-muted hover:text-text disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            {showAdvanced ? '▾' : '▸'} {t('config.advanced')} ({advanced.length})
          </button>
        </div>
      )}
      {entries.length > paging.sizes[0] && (
        <div className="px-4 sm:px-5 pb-3 border-t border-border">
          <Pagination page={page} pageSize={pageSize} total={entries.length} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </div>
      )}

      {sectionWritable && section.allowCustomKeys && !query.trim() && (
        <AddKeyRow
          taken={key => declared.has(key) || added.some(e => e.key === key)}
          disabled={saving}
          onAdd={onAddKey}
        />
      )}
    </section>
  );
}

function EntryRow({ id, entry, storage, editable, freeKey, pendingRestart, isNew, edit, serverError, saving, editors, showKey, onEdit }: {
  id: string;
  entry: ConfigEntry;
  storage: ConfigProviderStorage | undefined;
  editable: boolean;
  freeKey: boolean;
  /** Changed, and the change waits for a restart. */
  pendingRestart: boolean;
  isNew: boolean;
  edit: Edit | undefined;
  serverError: string | undefined;
  saving: boolean;
  editors: ReadonlyMap<string, ConfigEditor>;
  /** Shows the raw key under the label ("Show keys"). */
  showKey: boolean;
  onEdit: (edit: Edit | undefined) => void;
}) {
  const { t } = useI18n();
  const label = entry.label || entry.key;
  const changed = !!edit && (isNew || isChange(entry, edit));
  const result = edit && changed ? editChange(entry, edit) : null;
  const problem = result && 'problem' in result ? problemText(t, result.problem) : undefined;
  const error = problem ?? serverError;
  const source = sourceText(entry.source, storage);
  const secret = entry.sensitive || entry.type === 'secret';
  // A value from code is the default: there is nothing saved to reset
  const canReset = editable && !secret && !isNew && edit?.kind !== 'reset' && entry.origin !== 'code'
    && (freeKey || !sameValue(entry.value, entry.default) || (entry.source !== 'default' && entry.source !== 'code'));
  const unset = secret ? !entry.isSet : entry.value === null || entry.value === '' || (Array.isArray(entry.value) && entry.value.length === 0);

  return (
    <div className={`px-4 sm:px-5 py-3 flex flex-col md:flex-row md:items-start gap-2 md:gap-6 ${changed ? 'bg-primary/[0.04]' : ''}`} data-config-key={entry.key}>
      <div className="md:w-64 shrink-0 min-w-0">
        <label htmlFor={id} className="block text-sm text-text break-words">{label}</label>
        {showKey && label !== entry.key && <div className="text-[11px] font-mono text-subtle break-all">{entry.key}</div>}
        {entry.description && <div className="text-[11px] text-subtle mt-0.5">{entry.description}</div>}
        <div className="flex flex-wrap gap-1 mt-1.5">
          {!isNew && (
            <span title={t(source.hint)} data-source={entry.source} className="inline-flex">
              <Badge variant="neutral">{t(source.label)}</Badge>
            </span>
          )}
          {!isNew && entry.origin === 'code' && entry.source !== 'code' && (
            <span title={t('config.originCodeHint')} data-origin="code" className="inline-flex">
              <Badge variant="info">{t('config.originCode')}</Badge>
            </span>
          )}
          {!isNew && entry.origin === 'setting' && (
            <span title={t('config.originSettingHint')} data-origin="setting" className="inline-flex">
              <Badge variant="success">{t('config.originSetting')}</Badge>
            </span>
          )}
          {entry.required && (unset
            ? <span data-required="missing" className="inline-flex"><Badge variant="warning">{t('config.requiredMissing')}</Badge></span>
            : <span data-required className="inline-flex"><Badge variant="neutral">{t('config.required')}</Badge></span>)}
          {pendingRestart ? (
            <span title={t('restart.pendingBadgeHint')} data-pending-restart className="inline-flex">
              <Badge variant="warning">⟳ {t('restart.pendingBadge')}</Badge>
            </span>
          ) : entry.requiresRestart && <Badge variant="neutral">{t('config.restartBadge')}</Badge>}
          {!editable && <Badge variant="neutral">{t('config.readOnly')}</Badge>}
          {secret && (entry.isSet ? <Badge variant="info">{t('config.secretSet')}</Badge> : <Badge variant="neutral">{t('config.secretNotSet')}</Badge>)}
          {changed && <Badge variant="info">{t('config.modified')}</Badge>}
        </div>
      </div>
      <div className="flex-1 min-w-0 space-y-1.5" data-control>
        {editable ? (
          edit?.kind === 'reset' && !secret ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-warning">
                {freeKey ? t('config.willRemove') : t('config.willReset', { value: displayValue(entry.default) })}
              </span>
              <button type="button" onClick={() => onEdit(undefined)} className="px-2 py-1 rounded-md bg-control hover:bg-control-hover text-text">{t('config.undo')}</button>
            </div>
          ) : (
            <ConfigInput id={id} entry={entry} edit={edit} onEdit={onEdit} disabled={saving} error={error} editors={editors} />
          )
        ) : (
          <div id={id} className="text-sm font-mono text-text break-all whitespace-pre-wrap">
            {secret ? (entry.isSet ? '••••••••' : '—') : displayValue(entry.value)}
          </div>
        )}
        {error && <div role="alert" className="text-xs text-error">{error}</div>}
        {editable && (canReset || (edit && edit.kind !== 'reset')) && (
          <div className="flex flex-wrap gap-3 text-[11px]">
            {edit && !secret && (
              <button type="button" onClick={() => onEdit(undefined)} className="text-subtle hover:text-text underline-offset-2 hover:underline">{t('config.undo')}</button>
            )}
            {canReset && (
              <button type="button" onClick={() => onEdit({ kind: 'reset' })} className="text-subtle hover:text-text underline-offset-2 hover:underline">
                {freeKey ? t('config.removeKey') : t('config.resetToDefault')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Adds a key the section does not declare (sections with `allowCustomKeys`). */
function AddKeyRow({ taken, disabled, onAdd }: { taken: (key: string) => boolean; disabled: boolean; onAdd: (entry: ConfigEntry) => void }) {
  const { t } = useI18n();
  const form = useForm<{ key: string; type: ConfigEntryType }>({
    initial: { key: '', type: 'string' },
    rules: {
      key: [
        required(),
        custom<string, { key: string; type: ConfigEntryType }>(value => {
          const k = value.trim();
          if (!CONFIG_KEY.test(k)) return t('config.invalidKey');
          return taken(k) ? t('config.keyExists', { key: k }) : null;
        }),
      ],
    },
  });
  const keyProps = form.field('key');

  const add = form.handleSubmit(({ key, type }) => {
    const k = key.trim();
    onAdd({ key: k, label: k, description: '', type, value: null, default: null, source: 'runtime', mutable: true, requiresRestart: false, sensitive: false });
    form.reset({ key: '', type });
  });

  const error = form.visibleError('key');
  const errorText = useFormErrorText();

  return (
    <form id={form.formId} onSubmit={add} noValidate className="px-4 sm:px-5 py-3 border-t border-border">
      <div className="text-xs font-medium text-muted mb-2">{t('config.addKey')}</div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          {...keyProps}
          type="text"
          onChange={e => { keyProps.onChange(e); form.touch('key'); }}
          placeholder={t('config.newKeyPlaceholder')}
          aria-label={t('config.newKey')}
          disabled={disabled}
          className="flex-1 min-w-[10rem] max-w-xs px-3 py-2 text-sm font-mono bg-field border border-field-border rounded-lg text-text placeholder-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
        />
        <Select
          value={form.values.type}
          onChange={v => form.setValue('type', v)}
          options={FREE_KEY_TYPES.map(ty => ({ value: ty, label: ty }))}
          label={t('config.newKeyType')}
          disabled={disabled}
          size="md"
          width="auto"
        />
        <SubmitButton
          form={form}
          labels={{ key: t('config.newKey') }}
          disabled={disabled}
          className="px-3 py-2 text-sm bg-control hover:bg-control-hover text-text rounded-lg disabled:opacity-40"
        >
          {t('config.add')}
        </SubmitButton>
      </div>
      {error !== undefined && <div role="alert" className="mt-1.5 text-xs text-error">{errorText(error)}</div>}
    </form>
  );
}
