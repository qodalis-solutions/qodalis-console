import { useMemo, useState } from 'react';
import {
  ErrorState, FormDialog, FormField, Modal, SchemaForm, SkeletonText, applyParameterDefaults, custom, json, parametersToSchema, useApi, useAsync, useConsole, useForm, validateAgainstSchema, validateParameterValues,
  type FormError, type JsonSchemaSubset, type ParameterDef,
} from '@qodalis/console-kit';
import { errorCode, errorMessage, getFlow, getVersion, listRuns, runFlow } from './api';
import { useI18n } from './i18n';
import type { FlowDefinition, FlowListItem } from './types';
import { BUTTON, INPUT } from './ui';

/** Starts a debug run of the draft instead of a plain run: the breakpoints kept for the flow go with it. */
/** `published`: a code or file flow has no draft, so its published version is debugged. */
export interface DebugStart { breakpoints: string[]; published?: boolean }

export type RunnableFlow = Pick<FlowListItem, 'id' | 'name'> & Partial<Pick<FlowListItem, 'publishedVersion' | 'hasDraftChanges'>>;

const TRIGGER_ID = 'trigger';
const configOf = (definition: FlowDefinition | undefined) => (definition?.nodes.find(n => n.id === TRIGGER_ID)?.config ?? {}) as Record<string, unknown>;
const typeOf = (definition: FlowDefinition | undefined) => definition?.nodes.find(n => n.id === TRIGGER_ID)?.type;

/** The parameters of a manual trigger (`params`, spec section 7b), when it has some. */
export function paramsOf(definition: FlowDefinition | undefined): ParameterDef[] | null {
  if (typeOf(definition) !== 'trigger.manual') return null;
  const params = configOf(definition).params;
  return Array.isArray(params) && params.length > 0 ? (params as ParameterDef[]) : null;
}

/** The input schema of a manual trigger: its parameters' form, else its raw `inputSchema`, when it describes properties. */
export function inputSchemaOf(definition: FlowDefinition | undefined): JsonSchemaSubset | null {
  if (typeOf(definition) !== 'trigger.manual') return null;
  const params = paramsOf(definition);
  if (params) return parametersToSchema(params);
  const schema = configOf(definition).inputSchema as JsonSchemaSubset | undefined;
  return schema && typeof schema === 'object' && schema.properties && Object.keys(schema.properties).length > 0 ? { ...schema, type: 'object' } : null;
}

/** The event type an event trigger waits for. */
export function eventOf(definition: FlowDefinition | undefined): string | null {
  if (typeOf(definition) !== 'trigger.event') return null;
  const event = configOf(definition).event;
  return typeof event === 'string' && event ? event : null;
}

/** What the dialog offers for the draft: only with `flows:edit`, and only when the draft is not what is published. */
export const offersDraft = (flow: RunnableFlow, canEdit: boolean) => canEdit && (!flow.publishedVersion || !!flow.hasDraftChanges);

interface Definitions {
  published?: FlowDefinition;
  draft?: FlowDefinition;
}

function RunForm({ flow, defs, canEdit, draftOnly, debug, onClose, onStarted }: { flow: RunnableFlow; defs: Definitions; canEdit: boolean; draftOnly: boolean; debug?: DebugStart; onClose: () => void; onStarted: (runId: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { fetch } = useConsole();
  const published = (flow.publishedVersion ?? 0) > 0;
  const choice = !draftOnly && published && offersDraft(flow, canEdit);
  const forced = draftOnly || (!published && canEdit);
  const [serverField, setServerField] = useState<{ field?: string; message: string } | null>(null);

  const schemaFor = (draft: boolean) => inputSchemaOf(draft ? defs.draft : defs.published ?? defs.draft);
  const paramsFor = (draft: boolean) => paramsOf(draft ? defs.draft : defs.published ?? defs.draft);
  const check = (draft: boolean, schema: JsonSchemaSubset, data: Record<string, unknown>) => {
    const params = paramsFor(draft);
    return params ? validateParameterValues(params, data) : validateAgainstSchema(schema, data);
  };
  const form = useForm({
    initial: { draft: forced, text: '{}', data: {} as Record<string, unknown>, pause: true, fromRun: '' },
    rules: {
      text: [custom<string, { draft: boolean }>((value, values) => (schemaFor(values.draft) ? null : json()(value, values) as FormError | null))],
      data: [custom<Record<string, unknown>, { draft: boolean }>((value, values) => {
        const schema = schemaFor(values.draft);
        if (!schema) return null;
        return Object.values(check(values.draft, schema, value))[0] ?? null;
      })],
    },
  });
  const draft = form.values.draft;
  const schema = schemaFor(draft);
  const definition = draft ? defs.draft : defs.published ?? defs.draft;
  const event = eventOf(definition);

  const catalog = useAsync(async () => {
    if (!event) return null;
    try {
      const res = await fetch(`/api/v1/qcli/events/catalog?q=${encodeURIComponent(event)}&size=100`, { quiet: true });
      if (!res.ok) return null;
      const body = (await res.json()) as { items?: { type: string; sample?: unknown }[] };
      return body.items?.find(i => i.type === event) ?? null;
    } catch {
      return null;
    }
  }, [fetch, event]);
  const sample = catalog.data?.sample;
  // The inputs of recent runs of this flow, for a debug run to start from
  const recentRuns = useAsync(() => (debug ? listRuns(api, { flow: flow.id, size: 10 }).catch(() => null) : Promise.resolve(null)), [api, flow.id, debug]);
  const recent = recentRuns.data?.items ?? [];

  const dataErrors = useMemo(() => (schema && form.dirty ? check(draft, schema, form.values.data) : {}), [schema, form.dirty, form.values.data, draft]);
  const serverErrors: Record<string, FormError> = serverField?.field && schema ? { [serverField.field]: serverField.message } : {};

  return (
    <FormDialog
      title={debug ? t('flows.debug.title', { name: flow.name }) : t('flows.run.dialog.title', { name: flow.name })}
      form={form}
      onClose={onClose}
      submitLabel={debug ? t('flows.debug.start') : t('flows.action.run')}
      cancelLabel={t('flows.cancel')}
      labels={{ text: t('flows.run.dialog.input'), data: t('flows.run.dialog.input') }}
      onSubmit={async values => {
        setServerField(null);
        try {
          const params = paramsFor(values.draft);
          const input = params ? applyParameterDefaults(params, values.data) : schema ? values.data : JSON.parse(values.text || '{}');
          const res = await runFlow(api, flow.id, debug
            ? { ...(values.fromRun ? { fromRun: values.fromRun } : { input }), ...(debug.published ? {} : { version: 'draft' as const }), debug: true, ...(values.pause ? { pause: 'first' as const } : {}), ...(debug.breakpoints.length > 0 ? { breakpoints: debug.breakpoints } : {}) }
            : { input, ...(values.draft ? { version: 'draft' as const } : {}) });
          onStarted(res?.runId ?? '');
        } catch (err) {
          const code = errorCode(err);
          if (code === 'invalid_input') {
            const body = (err as { body?: { field?: string } }).body;
            setServerField({ field: body?.field, message: errorMessage(err) });
            if (!schema || !body?.field) form.setServerError('text', errorMessage(err));
            return;
          }
          if (debug && code === 'forbidden') form.setSubmitError(t('flows.debug.error.forbidden'));
          else if (code === 'not_published') form.setSubmitError(t('flows.run.error.not_published'));
          else if (code === 'permission_escalation') form.setSubmitError(t('flows.run.error.escalation', { detail: errorMessage(err) }));
          else if (code === 'not_runner') form.setSubmitError(t('flows.error.not_runner'));
          else if (code === 'flow_busy') form.setSubmitError(t('flows.run.error.flow_busy'));
          else form.setSubmitError(errorMessage(err));
        }
      }}
    >
      {event && <p className="text-xs text-muted">{t('flows.run.dialog.eventHint', { event })}</p>}
      {schema ? (
        <div>
          <SchemaForm
            schema={schema}
            value={form.values.data}
            onChange={v => { form.setValue('data', v); setServerField(null); }}
            errors={{ ...dataErrors, ...serverErrors }}
          />
          {serverField && !serverField.field && <p role="alert" className="text-xs text-error">{serverField.message}</p>}
        </div>
      ) : (
        <FormField form={form} name="text" label={t('flows.run.dialog.input')} hint={t('flows.run.dialog.inputHint')}>
          {p => <textarea {...p} rows={8} spellCheck={false} className={`${INPUT} font-mono`} />}
        </FormField>
      )}
      {sample !== undefined && !schema && (
        <div>
          <button type="button" className="text-xs text-accent underline" onClick={() => form.setValue('text', JSON.stringify(sample, null, 2))}>{t('flows.run.dialog.useSample')}</button>
        </div>
      )}
      {debug && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs text-text">
            <input type="checkbox" checked={form.values.pause} onChange={e => form.setValue('pause', e.target.checked)} />
            {t('flows.debug.pauseFirst')}
          </label>
          {recent.length > 0 && (
            <div className="text-xs space-y-1">
              <label htmlFor="debug-from-run" className="block text-muted">{t('flows.debug.fromRun')}</label>
              <select id="debug-from-run" className={INPUT} value={form.values.fromRun} onChange={e => form.setValue('fromRun', e.target.value)}>
                <option value="">{t('flows.debug.fromRun.none')}</option>
                {recent.map(r => <option key={r.id} value={r.id}>{r.id} · {r.status}</option>)}
              </select>
            </div>
          )}
        </div>
      )}
      {(choice || (forced && !draftOnly)) && (
        <label className="flex items-center gap-2 text-xs text-text">
          <input type="checkbox" checked={draft} disabled={forced} onChange={e => form.setValue('draft', e.target.checked)} />
          {t('flows.run.dialog.draft')}
        </label>
      )}
    </FormDialog>
  );
}

/**
 * Runs a flow: an input form built from the manual trigger's `inputSchema`, else JSON text; for an event trigger the input
 * stands in for the event's data (with the catalog's sample to start from); "Run the draft" when the draft differs from
 * what is published (or nothing is) and the viewer may edit. `definition` (the builder's draft) saves loading it.
 */
export default function RunDialog({ flow, canEdit, definition, draftOnly = false, debug, onClose, onStarted }: {
  flow: RunnableFlow;
  canEdit: boolean;
  definition?: FlowDefinition;
  draftOnly?: boolean;
  debug?: DebugStart;
  onClose: () => void;
  onStarted: (runId: string) => void;
}) {
  const { t } = useI18n();
  const api = useApi();
  const published = flow.publishedVersion ?? 0;
  const load = useAsync(async (): Promise<Definitions> => {
    const [pub, draft] = await Promise.all([
      published > 0 && !draftOnly && !debug ? getVersion(api, flow.id, published).then(v => v.definition) : Promise.resolve(undefined),
      definition ? Promise.resolve(definition) : (published === 0 || canEdit || draftOnly ? getFlow(api, flow.id).then(f => f.definition) : Promise.resolve(undefined)),
    ]);
    return { published: pub, draft };
  }, [api, flow.id, published, draftOnly, canEdit, definition]);

  if (load.error) return <FormDialogError message={t('flows.run.dialog.loadFailed')} error={load.error} onClose={onClose} onRetry={load.refetch} />;
  if (!load.data) return <FormDialogError loading onClose={onClose} message={t('flows.loading')} />;
  return <RunForm flow={flow} defs={load.data} canEdit={canEdit} draftOnly={draftOnly || !!debug} debug={debug} onClose={onClose} onStarted={onStarted} />;
}

function FormDialogError({ message, error, onClose, onRetry, loading }: { message: string; error?: unknown; onClose: () => void; onRetry?: () => void; loading?: boolean }) {
  const { t } = useI18n();
  return (
    <Modal open onClose={onClose} title={t('flows.action.run')} size="sm" actions={<button type="button" onClick={onClose} className={BUTTON}>{t('flows.cancel')}</button>}>
      {loading ? <SkeletonText lines={3} label={message} /> : <ErrorState title={message} error={error} onRetry={onRetry} />}
    </Modal>
  );
}
