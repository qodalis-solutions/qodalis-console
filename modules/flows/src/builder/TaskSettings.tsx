import { useMemo } from 'react';
import { ActorsPicker, ParameterListEditor, SchemaForm, Select, cleanParameters, type ParameterDef } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import type { FlowActors, FlowDefinition, FlowNode } from '../types';
import { BUTTON, INPUT } from '../ui';
import { useParkedEdges } from './parkedEdges';
import { checkOutcomeName, setOutcomes, taskOutcomes, updateConfig, type Catalog } from './definition';

const STYLES = ['default', 'primary', 'success', 'warning', 'danger'] as const;
/** The settings the task block draws itself (the generic form leaves them out). */
export const TASK_OWN_KEYS = ['actors', 'form', 'outcomes', 'due', 'remind'] as const;

type OnDefinition = (def: FlowDefinition, key?: string) => void;

/** The settings of "Ask a person": who may act, the form, the outcomes (each an exit of the step), due and remind. */
export default function TaskSettings({ def, node, catalog, readOnly, onDef }: { def: FlowDefinition; node: FlowNode; catalog: Catalog; readOnly: boolean; onDef: OnDefinition }) {
  const { t } = useI18n();
  const config = node.config ?? {};
  const set = (patch: Record<string, unknown>) => {
    const next = { ...config, ...patch };
    for (const key of Object.keys(next)) if (next[key] === undefined || next[key] === '' || (Array.isArray(next[key]) && (next[key] as unknown[]).length === 0)) delete next[key];
    onDef(updateConfig(def, node.id, next, catalog), `config:${node.id}`);
  };
  const outcomes = taskOutcomes(node);
  const names = outcomes.map(o => o.name);
  const durations = useMemo(() => ({
    type: 'object' as const,
    properties: {
      due: { type: 'string' as const, format: 'duration', title: t('flows.builder.task.due'), description: t('flows.builder.task.dueHint') },
      remind: { type: 'string' as const, format: 'duration', title: t('flows.builder.task.remind'), description: t('flows.builder.task.remindHint') },
    },
  }), [t]);
  const parked = useParkedEdges(def, node.id, '');
  const change = (at: number, patch: Partial<{ name: string; title: string; style: string }>) => {
    const next = outcomes.map((o, i) => (i === at ? { ...o, ...patch } : o));
    const name = patch.name;
    onDef(setOutcomes(def, node.id, next, catalog, name === undefined ? undefined : parked.rename(at, outcomes[at].name, name)), `outcomes:${node.id}`);
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <div className="text-xs font-medium text-heading">{t('flows.builder.task.actors')}</div>
        <p className="text-xs text-subtle">{t('flows.builder.task.actorsHint')}</p>
        <fieldset disabled={readOnly} className="contents">
          <ActorsPicker label={t('flows.builder.task.actors')} value={config.actors as FlowActors | undefined} disabled={readOnly} onChange={actors => set({ actors })} />
        </fieldset>
      </div>

      <div className="space-y-1">
        <div className="text-xs font-medium text-heading">{t('flows.builder.task.form')}</div>
        <ParameterListEditor value={Array.isArray(config.form) ? (config.form as ParameterDef[]) : []} disabled={readOnly} onChange={form => set({ form: cleanParameters(form) })} />
      </div>

      <div className="space-y-2">
        <div className="text-xs font-medium text-heading">{t('flows.builder.task.outcomes')}</div>
        <p className="text-xs text-subtle">{t('flows.builder.task.outcomesHint')}</p>
        {outcomes.map((o, i) => {
          const problem = checkOutcomeName(o.name, names.filter((_, j) => j !== i));
          return (
            <div key={i} role="group" aria-label={o.name || String(i + 1)} className="rounded-lg border border-border p-2 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label htmlFor={`o-name-${i}`} className="block text-xs text-muted">{t('flows.builder.task.outcome.name')}</label>
                  <input id={`o-name-${i}`} type="text" className={`${INPUT} font-mono`} value={o.name} disabled={readOnly} spellCheck={false} aria-invalid={!!problem} onChange={e => change(i, { name: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`o-title-${i}`} className="block text-xs text-muted">{t('flows.builder.task.outcome.title')}</label>
                  <input id={`o-title-${i}`} type="text" className={INPUT} value={o.title ?? ''} disabled={readOnly} onChange={e => change(i, { title: e.target.value })} />
                </div>
              </div>
              {problem && <p role="alert" className="text-xs text-error">{t(`flows.builder.task.outcome.${problem}` as const)}</p>}
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Select<string>
                    label={`${t('flows.builder.task.outcome.style')}: ${o.name}`}
                    size="md"
                    width="full"
                    disabled={readOnly}
                    options={STYLES.map(s => ({ value: s, label: t(`flows.builder.task.style.${s}` as const) }))}
                    value={o.style ?? 'default'}
                    onChange={style => change(i, { style })}
                  />
                </div>
                {!readOnly && outcomes.length > 1 && (
                  <button type="button" className={`${BUTTON} text-error`} aria-label={t('flows.builder.task.outcome.remove', { name: o.name })} onClick={() => onDef(setOutcomes(def, node.id, outcomes.filter((_, j) => j !== i), catalog, parked.remove(i, outcomes.length, o.name)), `outcomes:${node.id}`)}>×</button>
                )}
              </div>
            </div>
          );
        })}
        {!readOnly && (
          <button type="button" className={BUTTON} onClick={() => {
            let n = outcomes.length + 1;
            while (names.includes(`outcome${n}`)) n++;
            onDef(setOutcomes(def, node.id, [...outcomes, { name: `outcome${n}` }], catalog), `outcomes:${node.id}`);
          }}>{t('flows.builder.task.outcome.add')}</button>
        )}
      </div>

      <SchemaForm schema={durations} value={{ due: config.due, remind: config.remind }} disabled={readOnly} onChange={v => set({ due: v.due, remind: v.remind })} />
    </div>
  );
}
