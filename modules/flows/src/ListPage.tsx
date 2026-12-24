import { useState } from 'react';
import {
  Badge, DataTable, EmptyState, ErrorState, ExtensionLink, FormDialog, FormField, Pagination, SearchBox, Select, SkeletonTable, pattern, required,
  useApi, useAsync, useClampPage, useConfirm, useConsole, useForm, useLiveReload, useQueryPaging,
} from '@qodalis/console-kit';
import type { ButtonGroupItem, DropdownMenuItem } from '@qodalis/console-kit';
import { NAME_PATTERN, deleteFlow, disableFlow, duplicateFlow, enableFlow, errorCode, errorMessage, exportYaml, listFlows, runFlow } from './api';
import { STATUS_VARIANT, TRIGGER_ICON, stateOf, triggerKind, type Abilities } from './flowsView';
import { useI18n, type Translate } from './i18n';
import type { FlowListItem, FlowTriggerSummary } from './types';
import { BUTTON, INPUT, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc, downloadText } from './ui';

export type Go = (patch: Record<string, string | undefined>) => void;

const FILTER_KEYS = ['q', 'enabled'] as const;
const NONE = '—';

/** The trigger as the list shows it: an icon and a short text ("Run by hand", "On store:order.created", the cron text). */
export function triggerText(trigger: FlowTriggerSummary | undefined, t: Translate): { icon: string; text: string; zone?: string; title?: string } {
  const kind = triggerKind(trigger);
  switch (kind) {
    case 'manual':
      return { icon: TRIGGER_ICON.manual, text: t('flows.trigger.manual') };
    case 'event':
      return { icon: TRIGGER_ICON.event, text: trigger?.event ? t('flows.trigger.event', { event: trigger.event }) : t('flows.trigger.eventAny') };
    case 'schedule':
      return { icon: TRIGGER_ICON.schedule, text: trigger?.cron ?? t('flows.trigger.schedule'), zone: trigger?.timeZone, title: trigger?.timeZone ? t('flows.trigger.zone', { zone: trigger.timeZone }) : undefined };
    default:
      return { icon: TRIGGER_ICON.other, text: trigger?.type ?? NONE };
  }
}

function TriggerCell({ flow }: { flow: FlowListItem }) {
  const { t } = useI18n();
  const { icon, text, zone, title } = triggerText(flow.trigger, t);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted" title={title}>
      <span aria-hidden>{icon}</span>
      <span className="font-mono">{text}</span>
      {zone && <span className="text-subtle">{zone}</span>}
    </span>
  );
}

function StateBadge({ flow }: { flow: FlowListItem }) {
  const { t } = useI18n();
  const state = stateOf(flow);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant={state === 'enabled' ? 'success' : state === 'missing' ? 'error' : 'neutral'} dot>{t(`flows.state.${state}`)}</Badge>
      {flow.hasDraftChanges && (flow.publishedVersion ?? 0) > 0 && <Badge variant="warning">{t('flows.state.changes')}</Badge>}
    </span>
  );
}

/** The origin of a flow: "From <source>" for a flow a source defines (its detail as the tooltip), else "Console". */
function OriginBadge({ flow }: { flow: FlowListItem }) {
  const { t } = useI18n();
  if (flow.origin === 'code') {
    const source = flow.originTitle ?? flow.originSource;
    return <span title={flow.originDetail}><Badge variant="info">{source ? t('flows.origin.from', { source }) : t('flows.origin.code')}</Badge></span>;
  }
  return <Badge variant="neutral">{t('flows.origin.console')}</Badge>;
}

function LastRun({ flow }: { flow: FlowListItem }) {
  const { t, formatRelative, formatDate } = useI18n();
  const run = flow.lastRun;
  if (!run) return <span className="text-xs text-subtle">{NONE}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge variant={STATUS_VARIANT[run.status] ?? 'neutral'}>{t(`flows.run.status.${run.status}`)}</Badge>
      {run.startedAt && <span className="text-xs text-muted whitespace-nowrap" title={formatDate(run.startedAt)}>{formatRelative(run.startedAt)}</span>}
    </span>
  );
}

/** Asks the new flow's name (and title); the server answers 409 `name_taken` for a name in use. */
function DuplicateDialog({ flow, onClose, onDone }: { flow: FlowListItem; onClose: () => void; onDone: (name: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const suggestion = `${flow.name}-copy`;
  const form = useForm({
    initial: { name: NAME_PATTERN.test(suggestion) ? suggestion : '', title: flow.title ? t('flows.duplicate.titleCopy', { title: flow.title }) : '' },
    rules: { name: [required(), pattern(NAME_PATTERN, t('flows.duplicate.nameInvalid'))] },
  });
  return (
    <FormDialog
      title={t('flows.duplicate.title', { name: flow.name })}
      form={form}
      onClose={onClose}
      submitLabel={t('flows.duplicate.submit')}
      cancelLabel={t('flows.cancel')}
      labels={{ name: t('flows.duplicate.name') }}
      onSubmit={async values => {
        try {
          const copy = await duplicateFlow(api, flow.id, { name: values.name, ...(values.title.trim() ? { title: values.title.trim() } : {}) });
          onDone(copy?.name ?? values.name);
        } catch (err) {
          if (errorCode(err) === 'name_taken' || (err as { status?: number }).status === 409) {
            form.setServerError('name', t('flows.duplicate.nameTaken', { name: values.name }));
            return;
          }
          throw err;
        }
      }}
    >
      <FormField form={form} name="name" label={t('flows.duplicate.name')} hint={t('flows.duplicate.nameHint')} required>
        {p => <input {...p} autoFocus autoComplete="off" spellCheck={false} className={`${INPUT} font-mono`} />}
      </FormField>
      <FormField form={form} name="title" label={t('flows.duplicate.titleLabel')}>
        {p => <input {...p} autoComplete="off" className={INPUT} />}
      </FormField>
    </FormDialog>
  );
}

/**
 * The flows list: search and the enabled filter in the URL, paged by the server; a row opens the flow, and the actions
 * (Run, Enable or Disable, Duplicate, Export, Delete) depend on the permissions and on where the flow comes from.
 */
export default function ListPage({ params, go, can, open }: { params: URLSearchParams; go: Go; can: Abilities; open: (to: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const filters = Object.fromEntries(FILTER_KEYS.map(k => [k, params.get(k) ?? ''])) as Record<(typeof FILTER_KEYS)[number], string>;
  const filterKey = JSON.stringify(filters);
  const paging = useQueryPaging();
  const list = useAsync(
    () => listFlows(api, { q: filters.q, enabled: filters.enabled === '' ? undefined : filters.enabled === 'true', page: paging.page + 1, size: paging.pageSize }),
    [api, filterKey, paging.page, paging.pageSize],
  );
  useClampPage(paging, list.data?.total);
  // The list follows what happens to flows and their runs (a burst of events reloads once)
  useLiveReload('flow:*', list.refresh, { delay: 1000 });
  const [busy, setBusy] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState<FlowListItem | null>(null);

  const set = (key: (typeof FILTER_KEYS)[number], value: string) => go({ [key]: value || undefined });
  const filtered = FILTER_KEYS.some(k => filters[k]);

  /** Runs one row's action: its failure is a notice, and the row's buttons stay off meanwhile. */
  const act = async (flow: FlowListItem, work: () => Promise<void>) => {
    setBusy(flow.id);
    try {
      await work();
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const run = (flow: FlowListItem) => act(flow, async () => {
    const started = await runFlow(api, flow.id, {});
    notify(t('flows.run.started', { name: flow.name, runId: started?.runId ?? '' }), 'success');
    list.refresh();
  });

  const toggle = (flow: FlowListItem) => act(flow, async () => {
    if (flow.enabled) await disableFlow(api, flow.id);
    else await enableFlow(api, flow.id);
    notify(t(flow.enabled ? 'flows.disable.done' : 'flows.enable.done', { name: flow.name }), 'success');
    list.refresh();
  });

  const exportFlow = (flow: FlowListItem) => act(flow, async () => {
    const { yaml } = await exportYaml(api, { ids: [flow.id] });
    downloadText(`${flow.name}.flow.yaml`, yaml);
  });

  const remove = async (flow: FlowListItem) => {
    const ok = await confirm({
      title: t('flows.delete.title', { name: flow.name }),
      message: t('flows.delete.message'),
      confirmLabel: t('flows.delete.confirm'),
      cancelLabel: t('flows.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    await act(flow, async () => {
      try {
        await deleteFlow(api, flow.id);
      } catch (err) {
        if (errorCode(err) !== 'has_active_runs') throw err;
        // The server names the active runs; deleting anyway cancels them
        const forced = await confirm({
          title: t('flows.delete.activeTitle', { name: flow.name }),
          message: `${errorMessage(err)} ${t('flows.delete.activeMessage')}`,
          confirmLabel: t('flows.delete.force'),
          cancelLabel: t('flows.cancel'),
          tone: 'danger',
        });
        if (!forced) return;
        await deleteFlow(api, flow.id, true);
      }
      notify(t('flows.delete.done', { name: flow.name }), 'success');
      list.refresh();
    });
  };

  const rowActions = (flow: FlowListItem) => {
    const published = (flow.publishedVersion ?? 0) > 0;
    const state = stateOf(flow);
    const working = busy === flow.id;
    const items: ButtonGroupItem[] = [];
    if (can.run) {
      items.push({
        key: 'run',
        label: t('flows.action.run'),
        ariaLabel: `${t('flows.action.run')}: ${flow.name}`,
        disabled: !published || working,
        title: published ? undefined : t('flows.action.publishFirst'),
        onClick: e => { e.stopPropagation(); void run(flow); },
      });
    }
    if (can.publish) {
      const off = !published || state === 'missing';
      items.push({
        key: 'toggle',
        label: flow.enabled ? t('flows.action.disable') : t('flows.action.enable'),
        ariaLabel: `${flow.enabled ? t('flows.action.disable') : t('flows.action.enable')}: ${flow.name}`,
        disabled: off || working,
        title: !published ? t('flows.action.publishFirst') : state === 'missing' ? t('flows.action.missing') : undefined,
        onClick: e => { e.stopPropagation(); void toggle(flow); },
      });
    }
    const overflow: DropdownMenuItem[] = [];
    if (can.edit) overflow.push({ key: 'duplicate', label: t('flows.action.duplicate'), disabled: working, onSelect: () => setDuplicating(flow) });
    overflow.push({ key: 'export', label: t('flows.action.export'), disabled: working, onSelect: () => void exportFlow(flow) });
    // A flow a source defines cannot be deleted from here
    if (can.edit && flow.origin !== 'code') overflow.push({ key: 'delete', label: t('flows.action.delete'), tone: 'danger', disabled: working, onSelect: () => void remove(flow) });
    return <RowActions label={t('flows.action.label', { name: flow.name })} items={items} overflow={overflow} />;
  };

  const newButton = can.edit ? <button type="button" className={PRIMARY_BUTTON} onClick={() => open('/new')}>{t('flows.new')}</button> : undefined;

  return (
    <div className="space-y-3">
      <Toolbar>
        {newButton}
        {can.edit && <button type="button" className={BUTTON} onClick={() => open('/import')}>{t('flows.import')}</button>}
        <SearchBox value={filters.q} onApply={v => set('q', v)} label={t('flows.filter.search')} />
        <Select<string>
          label={t('flows.filter.state')}
          placeholder={t('flows.filter.state')}
          value={filters.enabled || null}
          onChange={v => set('enabled', v)}
          onClear={() => set('enabled', '')}
          options={[{ value: 'true', label: t('flows.state.enabled') }, { value: 'false', label: t('flows.state.disabled') }]}
        />
        {filtered && <button type="button" className={BUTTON} onClick={() => go(Object.fromEntries(FILTER_KEYS.map(k => [k, undefined])))}>{t('flows.filter.clear')}</button>}
      </Toolbar>

      {list.loading && !list.data ? (
        <SkeletonTable rows={5} columns={5} label={t('flows.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('flows.list.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : (
        <>
          <DataTable
            data={list.data.items}
            keyExtractor={f => f.id}
            onRowClick={f => open(`/${encodeURIComponent(f.id)}`)}
            emptyMessage={<EmptyState message={filtered ? t('flows.list.noMatch') : t('flows.list.empty')} action={filtered ? undefined : newButton} />}
            columns={[
              {
                key: 'name',
                header: t('flows.col.name'),
                render: f => (
                  <div className="min-w-0">
                    <ExtensionLink to={`/${encodeURIComponent(f.id)}`} onClick={e => e.stopPropagation()} className="font-mono text-sm font-medium text-heading hover:underline">{f.name}</ExtensionLink>
                    <MobileMeta>
                      <StateBadge flow={f} />
                      <TriggerCell flow={f} />
                    </MobileMeta>
                  </div>
                ),
              },
              {
                key: 'title',
                header: t('flows.col.title'),
                className: 'hidden sm:table-cell',
                render: f => (
                  <div className="min-w-0">
                    {f.title ? <Trunc text={f.title} className="text-sm text-text" /> : <span className="text-xs text-subtle">{NONE}</span>}
                    {f.description && <Trunc text={f.description} className="text-xs text-subtle" max="max-w-[16rem] xl:max-w-[26rem]" />}
                  </div>
                ),
              },
              { key: 'trigger', header: t('flows.col.trigger'), className: 'hidden md:table-cell', render: f => <TriggerCell flow={f} /> },
              { key: 'state', header: t('flows.col.state'), className: 'hidden sm:table-cell', render: f => <StateBadge flow={f} /> },
              { key: 'origin', header: t('flows.col.origin'), className: 'hidden lg:table-cell', render: f => <OriginBadge flow={f} /> },
              { key: 'lastRun', header: t('flows.col.lastRun'), className: 'hidden md:table-cell', render: f => <LastRun flow={f} /> },
              { key: 'actions', header: '', className: 'w-px whitespace-nowrap', render: f => <div onClick={e => e.stopPropagation()}>{rowActions(f)}</div> },
            ]}
          />
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {duplicating && (
        <DuplicateDialog
          flow={duplicating}
          onClose={() => setDuplicating(null)}
          onDone={name => {
            setDuplicating(null);
            notify(t('flows.duplicate.done', { name }), 'success');
            list.refresh();
          }}
        />
      )}
      {dialog}
    </div>
  );
}
