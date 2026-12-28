import { useMemo, useState } from 'react';
import { ActorsPicker, ChoiceSelect, CreatableSelect, PermissionMultiSelect, SchemaForm, Select, validateAgainstSchema, type FormError, type JsonSchemaSubset } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { registerBlockChoices } from '../blockChoices';
import { registerJobChoices } from '../jobChoices';
import { registerTaskChoices } from '../taskChoices';
import type { FlowActors, FlowDefinition, FlowLimits, FlowNode, FlowPolicy, StepCatalogEntry } from '../types';
import { BUTTON, INPUT } from '../ui';
import { useParkedEdges } from './parkedEdges';
import {
  TRIGGER_ID, availableVariables, checkNodeId, connect, disconnect, edgeFrom, isTrigger, portsOf, removeNode, renameNode, setCases, setFlowSettings, setLane, setName, updateConfig, updatePolicy, type PortChange,
  type Catalog,
} from './definition';
import type { BuilderIssue } from './issues';
import { JobParamsField, ManualTriggerParams } from './ParamsBlocks';
import TaskSettings, { TASK_OWN_KEYS } from './TaskSettings';
import WebhookBlock from './WebhookBlock';
import { POLICY_SCHEMA } from './issues';
import { reconcileConfig, taskConfigProblems } from './taskRules';

registerJobChoices();
registerBlockChoices();
registerTaskChoices();

export type OnDefinition = (def: FlowDefinition, key?: string) => void;

const label = (node: FlowNode) => node.name || node.id;
const asSchema = (s: unknown) => (s ?? { type: 'object', properties: {} }) as JsonSchemaSubset;

/** Server problems about a node's settings by the top-level setting they name (text as the server wrote it). */
function serverErrors(issues: BuilderIssue[], prefix = ''): Record<string, FormError> {
  const out: Record<string, FormError> = {};
  for (const i of issues) {
    if (i.local || !i.field || !i.message) continue;
    if (prefix ? !i.field.startsWith(prefix) : i.field.startsWith('policy.')) continue;
    const name = (prefix ? i.field.slice(prefix.length) : i.field).split('.')[0];
    out[name] ??= i.message;
  }
  return out;
}

function Field({ id, label: text, hint, error, children }: { id: string; label: string; hint?: string; error?: string | null; children: React.ReactNode }) {
  return (
    <div className="text-xs space-y-1">
      <label htmlFor={id} className="block text-muted">{text}</label>
      {children}
      {error ? <p role="alert" className="text-error break-words">{error}</p> : hint ? <p className="text-subtle">{hint}</p> : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-subtle">{title}</h3>
      {children}
    </section>
  );
}

/** The cases of a `control.switch`: renaming a case keeps its edge, removing one drops it. */
function CasesEditor({ def, node, catalog, readOnly, onDef }: { def: FlowDefinition; node: FlowNode; catalog: Catalog; readOnly: boolean; onDef: OnDefinition }) {
  const { t } = useI18n();
  const cases = Array.isArray(node.config.cases) ? (node.config.cases as string[]) : [];
  const parked = useParkedEdges(def, node.id, 'case:');
  const set = (next: string[], change?: PortChange) => onDef(setCases(def, node.id, next, catalog, change), `cases:${node.id}`);
  return (
    <div className="space-y-2" role="group" aria-label={t('flows.builder.cases')}>
      <div className="text-xs text-muted">{t('flows.builder.cases')}</div>
      {cases.map((c, i) => (
        <div key={i} className="flex items-center gap-2">
          <input type="text" aria-label={t('flows.builder.case', { n: i + 1 })} value={c} disabled={readOnly} className={`${INPUT} font-mono`} onChange={e => set(cases.map((x, j) => (j === i ? e.target.value : x)), parked.rename(i, c, e.target.value))} />
          <button type="button" className={BUTTON} disabled={readOnly} aria-label={t('flows.builder.caseRemove', { n: i + 1 })} onClick={() => set(cases.filter((_, j) => j !== i), parked.remove(i, cases.length, c))}>×</button>
        </div>
      ))}
      <button type="button" className={BUTTON} disabled={readOnly} onClick={() => set([...cases, ''])}>{t('flows.builder.caseAdd')}</button>
      <p className="text-[11px] text-subtle">{t('flows.builder.casesHint')}</p>
    </div>
  );
}

/** Where a port leads: a select of the other steps, or "End of the flow" (no edge). Works without the mouse. */
function ConnectSelect({ def, node, port, catalog, readOnly, onDef, text }: { def: FlowDefinition; node: FlowNode; port: string; catalog: Catalog; readOnly: boolean; onDef: OnDefinition; text?: string }) {
  const { t } = useI18n();
  const edge = edgeFrom(def, node.id, port);
  const options = def.nodes.filter(n => n.id !== node.id && !isTrigger(n, catalog)).map(n => ({ value: n.id, label: label(n) }));
  const name = port.startsWith('case:') ? port.slice(5) : port;
  return (
    <Select<string>
      label={t('flows.builder.connect', { port: name })}
      placeholder={text ?? t('flows.builder.connect.end')}
      size="md"
      width="full"
      disabled={readOnly}
      options={options}
      value={edge?.to ?? null}
      onChange={to => onDef(connect(def, node.id, port, to, catalog))}
      onClear={() => edge && onDef(disconnect(def, edge.id))}
    />
  );
}

const SECRET_REF = /^\{\{\s*secrets\.([A-Za-z0-9_.-]+)\s*\}\}$/;

/** A webhook's `secret`: the name of a stored secret, picked from the saved ones (or typed), written as `{{ secrets.<name> }}`, never the secret itself (spec 22.2). */
function WebhookSecret({ value, readOnly, onChange }: { value: unknown; readOnly: boolean; onChange: (secret: string) => void }) {
  const { t } = useI18n();
  const text = typeof value === 'string' ? value : '';
  const name = SECRET_REF.exec(text)?.[1] ?? '';
  const [typed, setTyped] = useState(name);
  const invalid = typed !== '' && !/^[A-Za-z0-9_.-]+$/.test(typed);
  // A secret saved as plain text is shown as a problem until a name replaces it
  const literal = text !== '' && !SECRET_REF.test(text);
  const apply = (next: string) => { setTyped(next); if (!/[^A-Za-z0-9_.-]/.test(next)) onChange(next ? `{{ secrets.${next} }}` : ''); };
  const input = (
    <input
      id="webhook-secret"
      type="text"
      spellCheck={false}
      autoComplete="off"
      className={`${INPUT} font-mono`}
      disabled={readOnly}
      value={typed}
      aria-invalid={invalid || (literal && typed === '')}
      onChange={e => apply(e.target.value)}
    />
  );
  return (
    <Field id="webhook-secret" label={t('flows.builder.webhook.secret')} hint={t('flows.builder.webhook.secretHint')} error={invalid ? t('flows.builder.webhook.secretInvalid') : literal && typed === '' ? t('flows.builder.webhook.secretLiteral') : null}>
      <ChoiceSelect id="webhook-secret" provider="secrets" allowCustom fallbackToText textInput={input} disabled={readOnly} invalid={invalid || (literal && typed === '')} value={typed} onChange={apply} />
    </Field>
  );
}

function NodeSettings({ def, node, catalog, entry, savedIds, readOnly, issues, onDef, onSelect, onEditAction, flowId }: {
  flowId?: string; def: FlowDefinition; node: FlowNode; catalog: Catalog; entry?: StepCatalogEntry; savedIds: ReadonlySet<string>; readOnly: boolean; issues: BuilderIssue[]; onDef: OnDefinition; onSelect: (id: string | null) => void; onEditAction?: (name: string) => void;
}) {
  const { t } = useI18n();
  const trigger = node.id === TRIGGER_ID || isTrigger(node, catalog);
  const isSwitch = node.type === 'control.switch';
  const ports = portsOf(node, catalog);
  const hasError = ports.includes('error');
  const [idText, setIdText] = useState(node.id);
  const idProblem = checkNodeId(def, node.id, idText);
  const lockedId = trigger || savedIds.has(node.id);
  // The lanes the flow already has
  const lanes = useMemo(() => [...new Set(def.nodes.map(n => n.lane).filter((l): l is string => !!l))], [def.nodes]);

  // A step with a `job` setting (format job) and a `params` object starts a job with parameters
  const jobStep = (entry?.configSchema as JsonSchemaSubset | undefined)?.properties?.job?.format === 'job' && (entry?.configSchema as JsonSchemaSubset | undefined)?.properties?.params !== undefined;
  const schema = useMemo<JsonSchemaSubset>(() => {
    const s = asSchema(entry?.configSchema);
    // The manual trigger's parameters and a job step's `params` have blocks of their own
    if (node.type === 'trigger.manual' || jobStep) {
      const hidden = node.type === 'trigger.manual' ? ['params', 'inputSchema'] : ['params'];
      const { [hidden[0]]: _a, [hidden[1] ?? hidden[0]]: _b, ...left } = s.properties ?? {};
      void _a; void _b;
      return { ...s, properties: left };
    }
    if (node.type === 'human.task') {
      const left = Object.fromEntries(Object.entries(s.properties ?? {}).filter(([k]) => !(TASK_OWN_KEYS as readonly string[]).includes(k)));
      return { ...s, properties: left, required: (s.required ?? []).filter(k => !(TASK_OWN_KEYS as readonly string[]).includes(k)) };
    }
    // The SQL is not a template (spec 22.3): its editor offers no variables, values go in `parameters`
    if (node.type === 'databases.query' && s.properties?.sql) return { ...s, properties: { ...s.properties, sql: { ...s.properties.sql, format: 'sql' } } };
    // The actors of a notification are picked like those of a human task, in a block of their own
    if (node.type === 'users.notify') {
      const { actors: _actors, ...left } = s.properties ?? {};
      void _actors;
      return { ...s, properties: left, required: (s.required ?? []).filter(k => k !== 'actors') };
    }
    // A webhook's secret is a reference, picked in a field of its own
    if (node.type === 'trigger.webhook') {
      const { secret: _s, ...left } = s.properties ?? {};
      void _s;
      return { ...s, properties: left };
    }
    if (!isSwitch) return s;
    const { cases: _cases, ...rest } = s.properties ?? {};
    void _cases;
    return { ...s, properties: rest, required: (s.required ?? []).filter(k => k !== 'cases') };
  }, [entry, isSwitch, jobStep, node.type]);
  // The step cache is for GET requests only: a method written out that is not exactly GET (as the server checks it: case-sensitive, not a template) says so on the group
  const method = node.type === 'action.http' && typeof node.config?.method === 'string' ? node.config.method : '';
  const cacheProblem: Record<string, string> = method !== '' && method !== 'GET' && node.config?.cache ? { cache: t('flows.builder.cacheGetOnly') } : {};
  const ruleProblems = useMemo(() => Object.fromEntries(Object.entries(taskConfigProblems(node.type, node.config ?? {})).map(([field, key]) => [field, t(`flows.${key}` as never)])), [node.type, node.config, t]);
  const errors = useMemo(() => ({ ...validateAgainstSchema(schema, node.config ?? {}), ...cacheProblem, ...ruleProblems, ...serverErrors(issues) }), [schema, node.config, issues, cacheProblem.cache, ruleProblems]); // eslint-disable-line react-hooks/exhaustive-deps

  const policy = useMemo<FlowPolicy>(() => node.policy ?? {}, [node.policy]);
  const policySchema = useMemo<JsonSchemaSubset>(() => ({
    ...POLICY_SCHEMA,
    properties: {
      retries: { ...POLICY_SCHEMA.properties!.retries, title: t('flows.builder.policy.retries') },
      retryDelay: { ...POLICY_SCHEMA.properties!.retryDelay, title: t('flows.builder.policy.retryDelay') },
      retryStrategy: { ...POLICY_SCHEMA.properties!.retryStrategy, title: t('flows.builder.policy.retryStrategy') },
      timeout: { ...POLICY_SCHEMA.properties!.timeout, title: t('flows.builder.policy.timeout') },
    },
  }), [t]);
  const policyErrors = useMemo(() => ({ ...validateAgainstSchema(POLICY_SCHEMA, policy as Record<string, unknown>), ...serverErrors(issues, 'policy.') }), [policy, issues]);
  const errorEdge = edgeFrom(def, node.id, 'error');
  const onError = policy.onError ?? (errorEdge ? 'branch' : 'fail');
  const setOnError = (value: NonNullable<FlowPolicy['onError']>) => onDef(updatePolicy(def, node.id, { ...policy, onError: value === 'fail' && !errorEdge ? undefined : value }));
  const goTo = (to: string) => onDef(updatePolicy(connect(def, node.id, 'error', to, catalog), node.id, { ...policy, onError: 'branch' }));

  // A read-only view of the flow for the choice lists that depend on it (the project of a step from the trigger, say)
  const flowView = useMemo(() => ({
    nodeId: node.id,
    trigger: (() => { const t = def.nodes.find(n => n.id === TRIGGER_ID) ?? def.nodes.find(n => isTrigger(n, catalog)); return t ? { type: t.type, config: t.config ?? {} } : undefined; })(),
    nodes: def.nodes.map(n => ({ id: n.id, type: n.type, config: n.config ?? {} })),
  }), [def.nodes, node.id, catalog]);
  const variables = useMemo(() => availableVariables(def, node.id, catalog, t('flows.actions.var.secrets')), [def, node.id, catalog, t]);
  const nameId = `node-name-${node.id}`;
  const idId = `node-id-${node.id}`;
  const connectable = ports.filter(p => p !== 'error');

  return (
    <div className="space-y-4">
      <div className="space-y-0.5">
        <div className="flex items-center gap-2 text-sm font-medium text-heading"><span aria-hidden>{entry?.icon ?? '◇'}</span>{entry?.title ?? node.type}</div>
        {entry?.description && <p className="text-xs text-subtle">{entry.description}</p>}
        {(!entry || !entry.available) && <p role="alert" className="text-xs text-error">{t('flows.builder.unavailable')}</p>}
      </div>

      <Section title={t('flows.builder.section.step')}>
        <Field id={nameId} label={t('flows.builder.nodeName')}>
          <input id={nameId} type="text" value={node.name ?? ''} disabled={readOnly} placeholder={node.id} className={INPUT} onChange={e => onDef(setName(def, node.id, e.target.value), `name:${node.id}`)} />
        </Field>
        {!trigger && (
          <Field id={`node-lane-${node.id}`} label={t('flows.builder.lane')} hint={t('flows.builder.laneHint')}>
            <CreatableSelect id={`node-lane-${node.id}`} size="md" width="full" existing={lanes} disabled={readOnly} value={node.lane ?? ''} onChange={lane => onDef(setLane(def, node.id, lane), `lane:${node.id}`)} />
          </Field>
        )}
        <Field id={idId} label={t('flows.builder.nodeId')} hint={lockedId ? (trigger ? undefined : t('flows.builder.nodeIdLocked')) : t('flows.builder.nodeIdHint')} error={!lockedId && idProblem ? t(`flows.builder.nodeIdProblem.${idProblem}`) : null}>
          <input
            id={idId}
            type="text"
            value={idText}
            disabled={readOnly || lockedId}
            spellCheck={false}
            className={`${INPUT} font-mono`}
            aria-invalid={!lockedId && !!idProblem}
            onChange={e => setIdText(e.target.value)}
            onBlur={() => {
              if (idProblem || idText === node.id) return setIdText(idProblem ? node.id : idText);
              onDef(renameNode(def, node.id, idText));
              onSelect(idText);
            }}
            onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </Field>
      </Section>

      <Section title={t('flows.builder.section.settings')}>
        <SchemaForm
          schema={schema}
          value={node.config ?? {}}
          errors={errors}
          disabled={readOnly}
          variables={variables}
          secrets={entry?.secrets === true}
          flow={flowView}
          onChange={config => onDef(updateConfig(def, node.id, reconcileConfig(node.type, node.config ?? {}, config), catalog), `config:${node.id}`)}
        />
        {node.type === 'trigger.manual' && (
          <ManualTriggerParams config={node.config ?? {}} readOnly={readOnly} onChange={config => onDef(updateConfig(def, node.id, config, catalog), `config:${node.id}`)} />
        )}
        {jobStep && (
          <JobParamsField
            job={typeof node.config?.job === 'string' ? node.config.job : ''}
            value={node.config?.params}
            readOnly={readOnly}
            variables={variables}
            onChange={params => { const { params: _p, ...rest } = node.config ?? {}; void _p; onDef(updateConfig(def, node.id, params ? { ...rest, params } : rest, catalog), `config:${node.id}`); }}
          />
        )}
        {node.type === 'users.notify' && (
          <div className="space-y-1">
            <div className="text-xs text-muted">{t('flows.builder.notify.actors')}</div>
            <fieldset disabled={readOnly} className="contents">
              <ActorsPicker label={t('flows.builder.notify.actors')} value={node.config?.actors as FlowActors | undefined} disabled={readOnly} onChange={actors => { const { actors: _a, ...rest } = node.config ?? {}; void _a; onDef(updateConfig(def, node.id, actors ? { ...rest, actors } : rest, catalog), `config:${node.id}`); }} />
            </fieldset>
          </div>
        )}
        {node.type === 'trigger.webhook' && <WebhookSecret value={node.config?.secret} readOnly={readOnly} onChange={secret => { const { secret: _s, ...rest } = node.config ?? {}; void _s; onDef(updateConfig(def, node.id, secret ? { ...rest, secret } : rest, catalog), `config:${node.id}`); }} />}
        {node.type === 'trigger.webhook' && flowId && <WebhookBlock flowId={flowId} saved={savedIds.has(node.id)} readOnly={readOnly} />}
        {node.type === 'human.task' && <TaskSettings def={def} node={node} catalog={catalog} readOnly={readOnly} onDef={onDef} />}
        {node.type.startsWith('custom.') && onEditAction && (
          <button type="button" className="text-xs text-primary hover:underline" onClick={() => onEditAction(node.type.slice('custom.'.length))}>{t('flows.builder.editAction')}</button>
        )}
        {isSwitch && <CasesEditor def={def} node={node} catalog={catalog} readOnly={readOnly} onDef={onDef} />}
      </Section>

      {connectable.length > 0 && (
        <Section title={t('flows.builder.section.next')}>
          {connectable.map(port => (
            <div key={port} className="space-y-1">
              <div className="text-xs text-muted font-mono">{port.startsWith('case:') ? port.slice(5) : port}</div>
              <ConnectSelect def={def} node={node} port={port} catalog={catalog} readOnly={readOnly} onDef={onDef} />
            </div>
          ))}
        </Section>
      )}

      {hasError && (
        <Section title={t('flows.builder.section.fails')}>
          <SchemaForm
            schema={policySchema}
            value={policy as Record<string, unknown>}
            errors={policyErrors}
            disabled={readOnly}
            onChange={value => onDef(updatePolicy(def, node.id, { ...value, onError: policy.onError } as FlowPolicy), `policy:${node.id}`)}
          />
          <Select<string>
            label={t('flows.builder.onError')}
            size="md"
            width="full"
            disabled={readOnly}
            options={[
              { value: 'fail', label: t('flows.builder.onError.fail') },
              { value: 'continue', label: t('flows.builder.onError.continue') },
              { value: 'branch', label: t('flows.builder.onError.branch') },
            ]}
            value={onError}
            onChange={v => setOnError(v as NonNullable<FlowPolicy['onError']>)}
          />
          {onError === 'branch' && (
            <div className="space-y-1">
              <div className="text-xs text-muted">{t('flows.builder.goTo')}</div>
              <Select<string>
                label={t('flows.builder.goTo')}
                placeholder={t('flows.builder.goTo.pick')}
                size="md"
                width="full"
                disabled={readOnly}
                options={def.nodes.filter(n => n.id !== node.id && !isTrigger(n, catalog)).map(n => ({ value: n.id, label: label(n) }))}
                value={errorEdge?.to ?? null}
                onChange={goTo}
                onClear={() => errorEdge && onDef(disconnect(def, errorEdge.id))}
              />
            </div>
          )}
        </Section>
      )}

      {!trigger && !readOnly && (
        <button type="button" className={`${BUTTON} text-error`} onClick={() => { onDef(removeNode(def, node.id, catalog)); onSelect(null); }}>{t('flows.builder.deleteNode')}</button>
      )}
    </div>
  );
}

const LIMITS_KEYS = ['maxConcurrentRuns', 'overlap', 'maxQueued'] as const;

/** The flow's own settings (nothing selected): title, description, variables, permissions and limits. */
function FlowSettings({ def, title, description, readOnly, onDef, onMeta }: {
  def: FlowDefinition; title: string; description: string; readOnly: boolean; onDef: OnDefinition; onMeta: (patch: { title?: string; description?: string }, key: string) => void;
}) {
  const { t } = useI18n();
  const schema = useMemo<JsonSchemaSubset>(() => ({
    type: 'object',
    properties: {
      variables: { type: 'object', title: t('flows.builder.variables'), description: t('flows.builder.variablesHint') },
      maxConcurrentRuns: { type: 'integer', minimum: 1, maximum: 100, default: 10, title: t('flows.builder.limits.maxConcurrentRuns') },
      overlap: { type: 'string', enum: ['queue', 'skip'], default: 'queue', title: t('flows.builder.limits.overlap') },
      maxQueued: { type: 'integer', minimum: 1, maximum: 100000, default: 1000, title: t('flows.builder.limits.maxQueued') },
    },
  }), [t]);
  const value = { ...(def.variables ? { variables: def.variables } : {}), ...(def.limits ?? {}) } as Record<string, unknown>;
  const errors = validateAgainstSchema(schema, value);
  return (
    <div className="space-y-4">
      <Section title={t('flows.builder.section.flow')}>
        <Field id="flow-title" label={t('flows.builder.flowTitle')}>
          <input id="flow-title" type="text" value={title} disabled={readOnly} className={INPUT} onChange={e => onMeta({ title: e.target.value }, 'title')} />
        </Field>
        <Field id="flow-description" label={t('flows.builder.flowDescription')}>
          <textarea id="flow-description" rows={3} value={description} disabled={readOnly} className={INPUT} onChange={e => onMeta({ description: e.target.value }, 'description')} />
        </Field>
      </Section>
      <Section title={t('flows.builder.section.permissions')}>
        <p className="text-xs text-subtle">{t('flows.builder.permissionsHint')}</p>
        <PermissionMultiSelect
          label={t('flows.builder.permissions')}
          size="md"
          width="full"
          disabled={readOnly}
          value={def.permissions ?? []}
          onChange={permissions => onDef(setFlowSettings(def, { permissions }))}
        />
      </Section>
      <Section title={t('flows.builder.section.runners')}>
        <p className="text-xs text-subtle">{t('flows.builder.runnersHint')}</p>
        <ActorsPicker label={t('flows.builder.section.runners')} value={def.runners} disabled={readOnly} onChange={runners => onDef(setFlowSettings(def, { runners: runners ?? null }), 'runners')} />
      </Section>
      <Section title={t('flows.builder.section.limits')}>
        <SchemaForm
          schema={schema}
          value={value}
          errors={errors}
          disabled={readOnly}
          onChange={next => {
            const limits: FlowLimits = {};
            for (const key of LIMITS_KEYS) if (next[key] !== undefined && next[key] !== '') (limits as Record<string, unknown>)[key] = next[key];
            onDef(setFlowSettings(def, { variables: (next.variables ?? {}) as Record<string, unknown>, limits }), 'flowSettings');
          }}
        />
      </Section>
    </div>
  );
}

/** The panel beside the canvas: the selected step's settings, or the flow's own when nothing is selected. */
export default function SettingsPanel({ flowId, def, selectedId, catalog, steps, savedIds, readOnly, issues, title, description, onDef, onMeta, onSelect, onEditAction }: {
  /** The flow's id (for what the server holds about it: a webhook's address). */
  flowId?: string;
  def: FlowDefinition;
  selectedId: string | null;
  catalog: Catalog;
  steps: StepCatalogEntry[];
  savedIds: ReadonlySet<string>;
  readOnly: boolean;
  issues: Map<string, BuilderIssue[]>;
  title: string;
  description: string;
  onDef: OnDefinition;
  onMeta: (patch: { title?: string; description?: string }, key: string) => void;
  onSelect: (id: string | null) => void;
  /** Opens the editor of a custom action (offered to people who may edit actions). */
  onEditAction?: (name: string) => void;
}) {
  const { t } = useI18n();
  const node = selectedId ? def.nodes.find(n => n.id === selectedId) : undefined;
  return (
    <aside aria-label={node ? t('flows.builder.settingsOf', { name: label(node) }) : t('flows.builder.settings')} className="min-w-0 rounded-xl border border-border bg-surface p-3 order-3 lg:order-none lg:min-h-0 lg:overflow-y-auto">
      {node
        ? <NodeSettings key={node.id} flowId={flowId} def={def} node={node} catalog={catalog} entry={steps.find(e => e.type === node.type)} savedIds={savedIds} readOnly={readOnly} issues={issues.get(node.id) ?? []} onDef={onDef} onSelect={onSelect} onEditAction={onEditAction} />
        : <FlowSettings def={def} title={title} description={description} readOnly={readOnly} onDef={onDef} onMeta={onMeta} />}
    </aside>
  );
}
