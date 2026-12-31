import { useState } from 'react';
import { FormDialog, FormField, Modal, PluginRequired, fetchAllPages, useApi, useAsync, useForm, custom } from '@qodalis/console-kit';
import { getAllPages } from './api';
import {
  createFromRecipe, getFlowsToPick, getRecipes, putAction, updateAutomationRecipe,
  type ActionSuccess, type ActionTarget, type FromRecipeAnswer, type Recipe, type RecipeField,
} from './actionsApi';
import { whenParts } from './sentenceView';
import { afterOf, fieldProblem, paramsOf, recipeIcon, recipeThenKey, paramsText, problemOf, successOf, unmetNeeds, visibleFields, type AfterKind } from './actionsView';
import { useErrorText } from './errors';
import { EVENT_RECIPE_EVENTS, flowEditorLink } from './flowsView';
import FlowEditorDialog, { useFlowEditorAvailable } from './FlowEditorDialog';
import { errorBody, isCode } from './api';
import { useI18n, type MessageKey } from './i18n';
import { Icon } from './icons';
import { INPUT, TEXTAREA } from './ui';

export interface RecipeEdit {
  actionId: string;
  recipeId: string;
  params: Record<string, unknown>;
  confirm?: string;
  success?: ActionSuccess;
  /** The row's key (`action:<id>` or `flow:<id>`): the recipe is edited in place. */
  automationKey: string;
}

/**
 * "Do something": the short list of what a button or a form can do (each a recipe, with what it needs when something is missing), then the few fields of the one chosen and, for a button,
 * "Ask first?" and "Afterwards show". One call makes the action and its flow; nobody has to know what those are. With `edit` it changes a recipe-made action instead.
 */
export default function RecipeDialog({ siteId, target, edit, named, onDone, onClose }: {
  siteId: string;
  target: ActionTarget;
  /** The button this is for: its label names the action ("Create your inbox"), its page names the sentence. */
  named?: { label: string | null; pageTitle: string };
  edit?: RecipeEdit;
  onDone: (answer: FromRecipeAnswer | null) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const api = useApi();
  const recipes = useAsync(() => getRecipes(api), [api]);
  const [picked, setPicked] = useState<string | null>(edit?.recipeId ?? null);
  const list = (recipes.data?.items ?? []).filter(r => r.for.includes(target.kind));
  const recipe = list.find(r => r.id === picked);

  // an event recipe says which event it listens to: that is the target the flow is made for
  // (the server builds the filter itself from the recipe and the ids: only the form is sent, and only to the recipe that is about one)
  const aimed: ActionTarget = target.kind === 'event' ? { kind: 'event', ...(recipe?.when ? { event: recipe.when.event } : {}), ...(recipe?.id === 'entry-approved' && target.formId ? { formId: target.formId } : {}) } : target;
  if (recipe) return <RecipeForm siteId={siteId} target={aimed} recipe={recipe} edit={edit} named={named} onBack={edit ? undefined : () => setPicked(null)} onDone={onDone} onClose={onClose} />;
  if (edit && recipes.data) return <Modal open size="sm" title={t('site.actions.edit')} onClose={onClose}><p className="text-sm text-muted">{t('site.actions.recipeGone')}</p></Modal>;

  return (
    <Modal open size="lg" title={t(target.kind === 'form' ? 'site.actions.dialogForm' : target.kind === 'event' ? 'site.actions.dialogEvent' : 'site.actions.dialogButton')} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-muted">{t(target.kind === 'form' ? 'site.actions.introForm' : target.kind === 'event' ? 'site.actions.introEvent' : 'site.actions.introButton')}</p>
        {recipes.loading && !recipes.data ? (
          <div role="status" aria-label={t('site.actions.loading')} className="grid gap-2 sm:grid-cols-2">{[0, 1, 2, 3].map(i => <div key={i} className="h-20 animate-pulse rounded-xl bg-control" />)}</div>
        ) : !recipes.data ? (
          <p role="alert" className="text-sm text-error">{t('site.actions.loadFailed')}</p>
        ) : list.length === 0 ? (
          <p className="text-sm text-muted">{t('site.actions.none')}</p>
        ) : (
          <ul aria-label={t('site.actions.choices')} className="grid gap-2 sm:grid-cols-2">
            {list.map(r => <RecipeCard key={r.id} recipe={r} onPick={() => setPicked(r.id)} />)}
          </ul>
        )}
      </div>
    </Modal>
  );
}

function RecipeCard({ recipe, onPick }: { recipe: Recipe; onPick: () => void }) {
  const { t, tOr } = useI18n();
  const unmet = unmetNeeds(recipe);
  // a recipe the server lists but cannot run yet (nothing to install or allow): a card that says so, not an error
  const comingSoon = recipe.id === 'add-row' && unmet.length > 0;
  const label = tOr(`site.actions.recipe.${recipe.id}`, recipe.label);
  return (
    <li className="flex flex-col">
      <button
        type="button"
        data-recipe={recipe.id}
        disabled={unmet.length > 0}
        onClick={onPick}
        className="flex w-full flex-1 flex-col items-start gap-1 rounded-xl border border-border bg-control p-3 text-left transition-colors enabled:hover:border-primary/50 enabled:hover:bg-control-hover disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="flex w-full items-center gap-2 text-sm font-medium text-heading"><Icon name={recipeIcon(recipe.id)} className="h-4 w-4 shrink-0 text-primary" /><span className="min-w-0 flex-1">{label}</span>{comingSoon && <span className="shrink-0 rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-medium text-muted">{t('site.actions.comingSoon')}</span>}</span>
        <span className="text-xs text-muted">{tOr(`site.actions.recipe.${recipe.id}.hint`, recipe.description)}</span>
      </button>
      {!comingSoon && unmet.map(n => (
        <div key={n.plugin} className="mt-1 px-1" data-need={n.plugin}>
          {!n.installed
            ? <PluginRequired compact plugin={n.plugin} name={tOr(`site.actions.plugin.${n.plugin}`, n.plugin)} state="missing" text={n.hint ?? t('site.actions.needsPlugin', { plugin: n.plugin })} />
            : <p role="note" className="text-xs text-warning">{n.hint ?? t('site.actions.needsPermission', { plugin: n.plugin })}</p>}
          {n.plugin === 'messaging' && n.installed && <a className="text-xs text-primary underline" href={flowEditorLink(window.location.pathname, '').replace(/\/flows\/.*$/, '/messaging')}>{t('site.actions.setUpMail')}</a>}
        </div>
      ))}
    </li>
  );
}

type RecipeValues = { params: Record<string, string>; confirm: string; afterKind: AfterKind; afterText: string; afterPage: string };

function RecipeForm({ siteId, target, recipe, edit, named, onBack, onDone, onClose }: { siteId: string; target: ActionTarget; recipe: Recipe; edit?: RecipeEdit; named?: { label: string | null; pageTitle: string }; onBack?: () => void; onDone: (answer: FromRecipeAnswer | null) => void; onClose: () => void }) {
  const { t, tOr } = useI18n();
  const api = useApi();
  const errorText = useErrorText();
  const button = target.kind === 'button';
  const pages = useAsync(() => (button ? getAllPages(api, siteId) : Promise.resolve([])), [api, siteId, button]);
  const after = afterOf(edit?.success);
  // what the server said about one field (invalid_params, unknown_flow), shown under it until it is changed
  const [serverProblems, setServerProblems] = useState<Record<string, string>>({});
  const form = useForm<RecipeValues>({
    initial: { params: paramsText(recipe, edit?.params), confirm: edit?.confirm ?? '', afterKind: after.kind, afterText: after.text, afterPage: after.pageId },
    rules: {
      params: [custom<Record<string, string>, RecipeValues>(values => {
        for (const f of visibleFields(recipe, values)) if (problemOf(recipe, f, values)) return t(`site.actions.field.${problemOf(recipe, f, values)}` as MessageKey, { name: tOr(`site.actions.field.${recipe.id}.${f.name}`, f.label) });
        return null;
      })],
      confirm: [v => ([...v].length > 200 ? t('site.actions.tooLong', { max: 200 }) : null)],
      afterText: [(v, values) => (values.afterKind === 'message' && v.trim() === '' ? t('site.actions.field.required', { name: t('site.actions.afterMessage') }) : [...v].length > 300 ? t('site.actions.tooLong', { max: 300 }) : null)],
      afterPage: [(v, values) => (values.afterKind === 'page' && v === '' ? t('site.actions.field.required', { name: t('site.actions.afterPage') }) : null)],
    },
  });
  const v = form.values;
  const setParam = (name: string, value: string) => {
    form.setValue('params', { ...v.params, [name]: value });
    form.touch('params');
    setServerProblems(prev => (name in prev ? Object.fromEntries(Object.entries(prev).filter(([k]) => k !== name)) : prev));
  };
  // "When the button Create your inbox on Landing is pressed → notify me in the Console", the sentence the Flows tab will show, as the values are typed
  const preview = (() => {
    const say = t as never;
    const thenWords = recipeThenKey(recipe.id, v.params);
    const then = (t as (key: string, params?: Record<string, string>) => string)(thenWords.key, thenWords.params);
    if (target.kind === 'button') {
      const label = named?.label || t('site.actions.defaultName', { page: named?.pageTitle ?? '' });
      return { when: whenParts({ kind: 'action', when: { kind: 'action', label }, usedBy: [{ pageId: '', pageTitle: named?.pageTitle ?? '', blockId: '' }] }, say, () => ''), then };
    }
    const event = recipe.when?.event ?? EVENT_RECIPE_EVENTS[recipe.id];
    if (target.kind === 'event' && event) return { when: whenParts({ kind: 'event', when: { kind: 'event', label: '', event }, usedBy: [] }, say, () => ''), then };
    return null;
  })();
  const title = edit ? t('site.actions.edit') : tOr(`site.actions.recipe.${recipe.id}`, recipe.label);

  const save = async (values: RecipeValues) => {
    const params = paramsOf(recipe, values.params);
    const success = successOf(values.afterKind, values.afterText, values.afterPage);
    try {
      if (edit) {
        await updateAutomationRecipe(api, siteId, edit.automationKey, params);
        if (edit.actionId) await putAction(api, siteId, edit.actionId, { confirm: values.confirm.trim() || undefined, ...(success ? { success } : {}) });
        onDone(null);
        return;
      }
      onDone(await createFromRecipe(api, siteId, { recipe: recipe.id, params, target, ...(named?.label ? { name: named.label } : {}), ...(values.confirm.trim() ? { confirm: values.confirm.trim() } : {}), ...(success ? { success } : {}) }));
    } catch (err) {
      if (isCode(err, 'recipe_detached', 409)) return void form.setSubmitError(t('site.actions.detached'));
      const body = errorBody(err) as { errors?: Array<{ field?: string; message?: string }>; needs?: Array<{ hint?: string; plugin?: string }> } | null;
      if (isCode(err, 'invalid_params', 400) && Array.isArray(body?.errors)) {
        setServerProblems(Object.fromEntries(body!.errors!.filter(e => e.field).map(e => [e.field!, e.message ?? ''])));
        return void form.setSubmitError(t('site.actions.fixFields'));
      }
      if (isCode(err, 'unknown_flow', 400)) {
        const field = recipe.fields.find(f => f.type === 'flow')?.name;
        if (field) setServerProblems({ [field]: t('site.actions.unknownFlow') });
        return void form.setSubmitError(t('site.actions.unknownFlow'));
      }
      if (isCode(err, 'recipe_needs', 409)) {
        // a task project the person may not manage: the hint goes under the project field
        const tasks = (body?.needs ?? []).find(n => n.plugin === 'tasks');
        const projectField = recipe.fields.find(f => f.name === 'project')?.name;
        if (tasks?.hint && projectField && (body?.needs ?? []).length === 1) return void setServerProblems({ [projectField]: tasks.hint });
      }
      if (isCode(err, 'recipe_needs', 409)) return void form.setSubmitError(`${t('site.actions.needsUnmet')} ${(body?.needs ?? []).map(n => n.hint ?? n.plugin).filter(Boolean).join(' ')}`.trim());
      form.setSubmitError(errorText(err));
    }
  };

  return (
    <FormDialog
      onClose={onClose}
      size="lg"
      title={title}
      form={form}
      onSubmit={save}
      submitLabel={edit ? t('site.actions.saveEdit') : t('site.actions.use')}
      labels={{ params: recipe.label, confirm: t('site.actions.ask'), afterText: t('site.actions.afterMessage'), afterPage: t('site.actions.afterPage') }}
      leading={onBack ? <button type="button" className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover rounded-lg" onClick={onBack}>{t('site.new.back')}</button> : undefined}
    >
      <p className="text-xs text-muted">{tOr(`site.actions.recipe.${recipe.id}.hint`, recipe.description)}</p>
      {preview && (
        <p data-testid="recipe-preview" aria-live="polite" className="rounded-lg bg-control px-3 py-2 text-xs text-muted">
          {preview.when.map((p, i) => (p.strong ? <strong key={i} className="font-medium text-heading">{p.text}</strong> : <span key={i}>{p.text}</span>))} → {preview.then}
        </p>
      )}
      {visibleFields(recipe, v.params).map(f => <RecipeFieldControl key={f.name} recipeId={recipe.id} field={f} value={v.params[f.name] ?? ''} onChange={value => setParam(f.name, value)} problem={form.submitted || form.touched.has('params') ? problemOf(recipe, f, v.params) : null} serverProblem={serverProblems[f.name]} />)}
      {button && (
        <fieldset className="space-y-3 border-t border-border pt-3">
          <FormField form={form} name="confirm" label={t('site.actions.ask')} hint={t('site.actions.askHint')}>{p => <input {...p} className={INPUT} placeholder={t('site.actions.askPlaceholder')} autoComplete="off" />}</FormField>
          <div className="space-y-2">
            <label className="block text-xs text-muted"><span className="mb-1 block">{t('site.actions.after')}</span>
              <select className={INPUT} value={v.afterKind} onChange={e => form.setValue('afterKind', e.target.value as AfterKind)}>
                <option value="none">{t('site.actions.after.none')}</option>
                <option value="message">{t('site.actions.after.message')}</option>
                <option value="page">{t('site.actions.after.page')}</option>
              </select>
            </label>
            {v.afterKind === 'message' && <FormField form={form} name="afterText" label={t('site.actions.afterMessage')}>{p => <input {...p} className={INPUT} autoComplete="off" />}</FormField>}
            {v.afterKind === 'page' && (
              <label className="block text-xs text-muted"><span className="mb-1 block">{t('site.actions.afterPage')}</span>
                <select className={INPUT} value={v.afterPage} onChange={e => form.setValue('afterPage', e.target.value)}>
                  <option value="">{t('site.actions.choosePage')}</option>
                  {(pages.data ?? []).map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </label>
            )}
          </div>
        </fieldset>
      )}
    </FormDialog>
  );
}

function RecipeFieldControl({ recipeId, field, value, onChange, problem, serverProblem }: { recipeId: string; field: RecipeField; value: string; onChange: (v: string) => void; problem: ReturnType<typeof fieldProblem>; serverProblem?: string }) {
  const { t, tOr } = useI18n();
  const api = useApi();
  const label = tOr(`site.actions.field.${recipeId}.${field.name}`, field.label);
  const help = field.help ? tOr(`site.actions.help.${recipeId}.${field.name}`, field.help) : undefined;
  const flows = useAsync(() => (field.type === 'flow' ? fetchAllPages(q => getFlowsToPick(api, q)) : Promise.resolve(null)), [api, field.type]);
  const embeddable = useFlowEditorAvailable();
  const [creating, setCreating] = useState(false);
  const id = `rf-${recipeId}-${field.name}`;
  let control;
  if (field.type === 'select') {
    control = (
      <select id={id} className={INPUT} value={value} onChange={e => onChange(e.target.value)}>
        {!field.required && field.name !== 'do' && <option value="">{t('site.form.select.none')}</option>}
        {(field.options ?? []).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  } else if (field.type === 'flow') {
    control = (
      <div className="space-y-1">
        <select id={id} className={INPUT} value={value} onChange={e => onChange(e.target.value)}>
          <option value="">{flows.loading && !flows.data ? t('site.actions.loading') : t('site.actions.chooseFlow')}</option>
          {(flows.data ?? []).map(f => <option key={f.id} value={f.id}>{f.title || f.name}</option>)}
        </select>
        {embeddable ? (
          <button type="button" className="text-xs text-primary underline" onClick={() => setCreating(true)}>{t('site.actions.newFlowHere')}</button>
        ) : (
          <a className="text-xs text-primary underline" href={flowEditorLink(window.location.pathname, '').replace(/\/flows\/.*$/, '/flows')} target="_blank" rel="noopener noreferrer">{t('site.actions.newFlow')}</a>
        )}
        {creating && (
          <FlowEditorDialog
            route="/x/flows/new"
            onClose={() => setCreating(false)}
            onSaved={flow => {
              // the new flow is in the list and chosen, whatever the person does next in the editor
              flows.refetch();
              onChange(flow.id);
            }}
          />
        )}
      </div>
    );
  } else if (field.type === 'textarea' || field.type === 'mapping') {
    control = <textarea id={id} rows={field.type === 'mapping' ? 4 : 3} className={field.type === 'mapping' ? TEXTAREA : `${INPUT} resize-y`} value={value} onChange={e => onChange(e.target.value)} spellCheck={false} placeholder={field.type === 'mapping' ? 'column = field' : undefined} />;
  } else {
    control = <input id={id} className={INPUT} type="text" inputMode={field.type === 'url' ? 'url' : field.type === 'email' ? 'email' : undefined} value={value} onChange={e => onChange(e.target.value)} autoComplete="off" spellCheck={false} aria-invalid={problem ? true : undefined} />;
  }
  return (
    <div className="space-y-1 text-xs">
      <label htmlFor={id} className="block text-muted">{label}{field.required ? <span aria-hidden> *</span> : null}</label>
      {control}
      {help && <p className="text-subtle">{help}</p>}
      {problem && <p role="alert" className="text-error">{t(`site.actions.field.${problem}` as MessageKey, { name: label })}</p>}
      {!problem && serverProblem && <p role="alert" className="text-error">{serverProblem}</p>}
    </div>
  );
}
