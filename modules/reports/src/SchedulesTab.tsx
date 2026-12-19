import { useMemo, useState, type KeyboardEvent } from 'react';
import {
  Badge, DataTable, EmptyState, ErrorState, FormDialog, FormField, MultiSelect, Pagination, Select, SkeletonTable, errorText, useApi, useAsync, useClampPage, useConfirm, useConsole, useForm, useQueryPaging,
} from '@qodalis/console-kit';
import {
  createSchedule, deleteSchedule, getSchedules, runScheduleNow, updateSchedule, type ReportDefinition, type ReportsCapabilities, type Schedule, type ScheduleDelivery, type ScheduleInput,
} from './api';
import { useI18n, type MessageKey } from './i18n';
import ParameterForm from './ParameterForm';
import {
  CRON_PRESETS, browserTimeZone, cronFromParts, defaultValues, isCron, paramProblems, partsFromCron, timeZones, toRequestParams, valuesFromRequest, type CronPreset, type ParamValues,
} from './reportsView';
import { Check, INPUT, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar } from './ui';

const NONE = '—';
const CHANNELS = ['email', 'telegram', 'slack', 'webhook'];
const TONE: Record<string, 'success' | 'warning' | 'error' | 'neutral'> = { completed: 'success', success: 'success', partial: 'warning', failed: 'error' };

type ScheduleForm = {
  name: string;
  preset: CronPreset;
  time: string;
  weekday: number;
  day: number;
  custom: string;
  timeZone: string;
  params: ParamValues;
  formats: string[];
  deliveryKind: 'none' | 'messaging' | 'hook';
  channel: string;
  to: string[];
  attach: boolean;
  enabled: boolean;
};

function formFrom(def: ReportDefinition, schedule: Schedule | null, caps: ReportsCapabilities): ScheduleForm {
  const parts = partsFromCron(schedule?.cron ?? '0 8 * * *');
  const delivery = schedule?.delivery;
  return {
    name: schedule?.name ?? '',
    ...parts,
    timeZone: schedule?.timeZone ?? browserTimeZone(),
    params: schedule ? valuesFromRequest(def.parameters, schedule.params) : defaultValues(def.parameters),
    formats: schedule?.formats ?? (caps.formats.some(f => f.format === 'pdf') ? ['pdf'] : caps.formats.slice(0, 1).map(f => f.format)),
    deliveryKind: delivery?.kind ?? 'none',
    channel: delivery?.kind === 'messaging' ? delivery.channel : 'email',
    to: delivery?.kind === 'messaging' ? delivery.to : [],
    attach: delivery?.kind === 'messaging' ? delivery.attach : false,
    enabled: schedule?.enabled ?? true,
  };
}

function inputFrom(def: ReportDefinition, v: ScheduleForm): ScheduleInput {
  const delivery: ScheduleDelivery = v.deliveryKind === 'messaging' ? { kind: 'messaging', channel: v.channel.trim(), to: v.to, attach: v.attach } : v.deliveryKind === 'hook' ? { kind: 'hook' } : null;
  return {
    name: v.name.trim(),
    cron: cronFromParts(v),
    timeZone: v.timeZone,
    params: toRequestParams(def.parameters, v.params),
    formats: v.formats,
    delivery,
    enabled: v.enabled,
  };
}

/** Recipients as chips: type an address (or `user:<id>`) and press Enter or comma. */
function RecipientsInput({ id, value, onChange, label, placeholder }: { id: string; value: string[]; onChange: (v: string[]) => void; label: string; placeholder: string }) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const add = () => {
    const items = text.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean).filter(s => !value.includes(s));
    if (items.length) onChange([...value, ...items]);
    setText('');
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && text === '' && value.length) onChange(value.slice(0, -1));
  };
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul aria-label={label} className="flex flex-wrap gap-1.5">
          {value.map(to => (
            <li key={to} className="inline-flex items-center gap-1 rounded-full border border-border bg-control px-2 py-0.5 text-xs text-text">
              {to}
              <button type="button" aria-label={t('reports.schedule.removeRecipient', { name: to })} onClick={() => onChange(value.filter(x => x !== to))} className="text-muted hover:text-text">✕</button>
            </li>
          ))}
        </ul>
      )}
      <input id={id} value={text} onChange={e => setText(e.target.value)} onKeyDown={key} onBlur={add} placeholder={placeholder} className={INPUT} />
    </div>
  );
}

function ScheduleDialog({ definition, caps, editing, onClose, onSaved }: { definition: ReportDefinition; caps: ReportsCapabilities; editing: Schedule | null; onClose: () => void; onSaved: (name: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const zones = useMemo(() => timeZones(), []);
  const form = useForm<ScheduleForm>({
    initial: formFrom(definition, editing, caps),
    rules: {
      name: v => (String(v).trim() ? null : { key: 'formRequired' }),
      formats: v => (v.length ? null : { key: 'formRequired' }),
      time: v => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? null : t('reports.schedule.problem.time')),
      timeZone: v => (v ? null : { key: 'formRequired' }),
    },
    validate: v => ({
      custom: v.preset === 'custom' && !isCron(v.custom) ? t('reports.schedule.problem.cron') : null,
      params: Object.keys(paramProblems(definition.parameters, v.params)).length ? t('reports.schedule.problem.params') : null,
      channel: v.deliveryKind === 'messaging' && !v.channel.trim() ? { key: 'formRequired' } : null,
      to: v.deliveryKind === 'messaging' && v.to.length === 0 ? t('reports.schedule.problem.recipients') : null,
    }),
  });
  const v = form.values;
  const labels = { name: t('reports.schedule.name'), formats: t('reports.schedule.formats'), time: t('reports.schedule.time'), custom: t('reports.schedule.cron'), params: t('reports.viewer.parameters'), channel: t('reports.schedule.channel'), to: t('reports.schedule.recipients'), timeZone: t('reports.schedule.timeZone') };
  const weekdays = [0, 1, 2, 3, 4, 5, 6].map(d => ({ value: String(d), label: new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + d))) }));
  const problems = paramProblems(definition.parameters, v.params);

  return (
    <FormDialog
      onClose={onClose}
      title={editing ? t('reports.schedule.editTitle', { name: editing.name }) : t('reports.schedule.addTitle')}
      size="lg"
      form={form}
      labels={labels}
      submitLabel={t('reports.save')}
      cancelLabel={t('reports.cancel')}
      onSubmit={async values => {
        const input = inputFrom(definition, values);
        if (editing) await updateSchedule(api, definition.id, editing.id, input);
        else await createSchedule(api, definition.id, input);
        onSaved(input.name);
      }}
    >
      <FormField form={form} name="name" label={labels.name} required>
        {props => <input {...props} className={INPUT} autoFocus />}
      </FormField>

      <fieldset className="space-y-2">
        <legend className="text-xs text-muted mb-1">{t('reports.schedule.when')}</legend>
        <div className="flex flex-wrap items-end gap-3">
          <div className="text-xs space-y-1">
            <span className="block text-muted" id="sched-preset-label">{t('reports.schedule.preset')}</span>
            <Select<string>
              label={t('reports.schedule.preset')}
              size="md"
              width="auto"
              value={v.preset}
              onChange={x => form.setValue('preset', x as CronPreset)}
              options={CRON_PRESETS.map(p => ({ value: p, label: t(`reports.schedule.preset.${p}` as MessageKey) }))}
            />
          </div>
          {v.preset !== 'custom' && (
            <FormField form={form} name="time" label={labels.time} required>
              {props => <input {...props} type="time" className={`${INPUT} w-auto`} />}
            </FormField>
          )}
          {v.preset === 'weekly' && (
            <div className="text-xs space-y-1">
              <span className="block text-muted">{t('reports.schedule.weekday')}</span>
              <Select<string> label={t('reports.schedule.weekday')} size="md" width="auto" value={String(v.weekday)} onChange={x => form.setValue('weekday', Number(x))} options={weekdays} />
            </div>
          )}
          {v.preset === 'monthly' && (
            <div className="text-xs space-y-1">
              <span className="block text-muted">{t('reports.schedule.day')}</span>
              <Select<string> label={t('reports.schedule.day')} size="md" width="auto" value={String(v.day)} onChange={x => form.setValue('day', Number(x))} options={Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} />
            </div>
          )}
          {v.preset === 'custom' && (
            <FormField form={form} name="custom" label={labels.custom} hint={t('reports.schedule.cronHint')} required className="min-w-[14rem]">
              {props => <input {...props} className={`${INPUT} font-mono`} placeholder="0 8 * * 1" />}
            </FormField>
          )}
          <div className="text-xs space-y-1">
            <span className="block text-muted">{labels.timeZone}</span>
            <Select<string> label={labels.timeZone} size="md" width="auto" searchable value={v.timeZone} onChange={x => form.setValue('timeZone', x)} options={zones.map(z => ({ value: z, label: z }))} />
          </div>
        </div>
        {v.preset !== 'custom' && <p className="text-[11px] text-subtle font-mono" data-testid="cron-preview">{cronFromParts(v)}</p>}
      </fieldset>

      {definition.parameters.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-xs text-muted mb-1">{labels.params}</legend>
          <ParameterForm parameters={definition.parameters} values={v.params} onChange={x => form.setValue('params', x)} problems={problems} />
          <p className="text-[11px] text-subtle">{t('reports.schedule.presetsHint')}</p>
        </fieldset>
      )}

      <FormField form={form} name="formats" label={labels.formats} required>
        {props => (
          <MultiSelect id={props.id} size="md" width="full" options={caps.formats.map(f => ({ value: f.format, label: f.title || f.format }))} value={v.formats} onChange={x => form.setValue('formats', x)} clearable maxChips={4} />
        )}
      </FormField>

      <fieldset className="space-y-2">
        <legend className="text-xs text-muted mb-1">{t('reports.schedule.delivery')}</legend>
        <Select<string>
          label={t('reports.schedule.delivery')}
          size="md"
          width="auto"
          value={v.deliveryKind}
          onChange={x => form.setValue('deliveryKind', x as ScheduleForm['deliveryKind'])}
          options={[
            { value: 'none', label: t('reports.schedule.delivery.none') },
            ...(caps.delivery.includes('messaging') ? [{ value: 'messaging', label: t('reports.schedule.delivery.messaging') }] : []),
            ...(caps.delivery.includes('hook') ? [{ value: 'hook', label: t('reports.schedule.delivery.hook') }] : []),
          ]}
        />
        {v.deliveryKind === 'messaging' && (
          <div className="space-y-2">
            <FormField form={form} name="channel" label={labels.channel} required>
              {props => (
                <>
                  <input {...props} list="reports-channels" className={INPUT} />
                  <datalist id="reports-channels">{CHANNELS.map(c => <option key={c} value={c} />)}</datalist>
                </>
              )}
            </FormField>
            <FormField form={form} name="to" label={labels.to} hint={t('reports.schedule.recipientsHint')} required>
              {props => <RecipientsInput id={props.id} value={v.to} onChange={x => form.setValue('to', x)} label={labels.to} placeholder="name@example.com, user:42" />}
            </FormField>
            {caps.attachments && <Check label={t('reports.schedule.attach')} checked={v.attach} onChange={x => form.setValue('attach', x)} />}
          </div>
        )}
      </fieldset>
      <Check label={t('reports.schedule.enabled')} checked={v.enabled} onChange={x => form.setValue('enabled', x)} />
    </FormDialog>
  );
}

/** The report's schedules (`reports:schedule`, shown when the server announces `reports.schedules`): add, edit, run now, enable, delete. */
export default function SchedulesTab({ definition, caps, onChanged }: { definition: ReportDefinition; caps: ReportsCapabilities; onChanged?: () => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging({ prefix: 'sch' });
  const list = useAsync(() => getSchedules(api, definition.id, paging.page + 1, paging.pageSize), [api, definition.id, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [target, setTarget] = useState<{ kind: 'add' } | { kind: 'edit'; schedule: Schedule } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (key: string, work: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try {
      await work();
      if (done) notify(done, 'success');
      list.refresh();
      onChanged?.();
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggle = (s: Schedule) => act(`toggle:${s.id}`, () => updateSchedule(api, definition.id, s.id, { name: s.name, cron: s.cron, timeZone: s.timeZone, params: s.params, formats: s.formats, delivery: s.delivery, enabled: !s.enabled }));
  const runNow = (s: Schedule) => act(`run:${s.id}`, () => runScheduleNow(api, definition.id, s.id), t('reports.schedule.started', { name: s.name }));
  const remove = (s: Schedule) =>
    void confirm({
      title: t('reports.schedule.deleteTitle', { name: s.name }),
      message: t('reports.schedule.deleteMessage'),
      confirmLabel: t('reports.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteSchedule(api, definition.id, s.id);
          notify(t('reports.schedule.deleted', { name: s.name }), 'success');
          list.refresh();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={5} label={t('reports.loading')} />;
  if (!list.data) return <ErrorState title={t('reports.schedule.loadFailed')} error={list.error} onRetry={list.refetch} />;

  const deliveryText = (d: ScheduleDelivery) => (d === null ? t('reports.schedule.delivery.none') : d.kind === 'hook' ? t('reports.schedule.delivery.hook') : `${d.channel}: ${d.to.join(', ')}`);

  return (
    <div className="space-y-3">
      <Toolbar>
        <button type="button" className={PRIMARY_BUTTON} onClick={() => setTarget({ kind: 'add' })}>{t('reports.schedule.add')}</button>
      </Toolbar>
      <DataTable
        data={list.data.items}
        keyExtractor={s => s.id}
        emptyMessage={<EmptyState message={t('reports.schedule.empty')} />}
        columns={[
          {
            key: 'name',
            header: t('reports.schedule.name'),
            render: s => (
              <div className="min-w-0">
                <div className="font-medium text-heading">{s.name}</div>
                <MobileMeta><span className="font-mono">{s.cron}</span><Badge variant={s.enabled ? 'success' : 'neutral'}>{s.enabled ? t('reports.schedule.on') : t('reports.schedule.off')}</Badge></MobileMeta>
              </div>
            ),
          },
          { key: 'cron', header: t('reports.schedule.cron'), className: 'hidden sm:table-cell', render: s => <span className="text-xs font-mono text-muted whitespace-nowrap">{s.cron} <span className="font-sans">· {s.timeZone}</span></span> },
          { key: 'formats', header: t('reports.schedule.formats'), className: 'hidden md:table-cell', render: s => <span className="text-xs text-muted">{s.formats.join(', ') || NONE}</span> },
          { key: 'delivery', header: t('reports.schedule.delivery'), className: 'hidden lg:table-cell', render: s => <span className="text-xs text-muted">{deliveryText(s.delivery)}</span> },
          { key: 'enabled', header: t('reports.schedule.enabled'), className: 'hidden sm:table-cell', render: s => <Badge variant={s.enabled ? 'success' : 'neutral'}>{s.enabled ? t('reports.schedule.on') : t('reports.schedule.off')}</Badge> },
          {
            key: 'last',
            header: t('reports.schedule.lastRun'),
            className: 'hidden md:table-cell',
            render: s => (
              <span className="text-xs text-muted inline-flex items-center gap-1.5 whitespace-nowrap">
                {s.lastRunAt ? formatDate(s.lastRunAt, { dateStyle: 'medium', timeStyle: 'short' }) : NONE}
                {s.lastStatus && <Badge variant={TONE[s.lastStatus] ?? 'neutral'}>{s.lastStatus}</Badge>}
              </span>
            ),
          },
          {
            key: 'actions',
            header: '',
            className: 'w-px whitespace-nowrap',
            render: s => (
              <RowActions
                label={t('reports.schedule.actionsFor', { name: s.name })}
                items={[
                  { key: 'edit', label: t('reports.edit'), ariaLabel: `${t('reports.edit')} ${s.name}`, onClick: () => setTarget({ kind: 'edit', schedule: s }) },
                  { key: 'run', label: t('reports.schedule.runNow'), ariaLabel: `${t('reports.schedule.runNow')} ${s.name}`, loading: busy === `run:${s.id}`, onClick: () => void runNow(s) },
                  { key: 'toggle', label: s.enabled ? t('reports.schedule.disable') : t('reports.schedule.enable'), ariaLabel: `${s.enabled ? t('reports.schedule.disable') : t('reports.schedule.enable')} ${s.name}`, loading: busy === `toggle:${s.id}`, onClick: () => void toggle(s) },
                  { key: 'delete', label: t('reports.delete'), ariaLabel: `${t('reports.delete')} ${s.name}`, tone: 'danger', onClick: () => remove(s) },
                ]}
              />
            ),
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {target && (
        <ScheduleDialog
          definition={definition}
          caps={caps}
          editing={target.kind === 'edit' ? target.schedule : null}
          onClose={() => setTarget(null)}
          onSaved={name => {
            setTarget(null);
            notify(t('reports.schedule.saved', { name }), 'success');
            list.refresh();
            onChanged?.();
          }}
        />
      )}
      {dialog}
    </div>
  );
}

