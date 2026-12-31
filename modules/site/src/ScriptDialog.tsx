import { useMemo } from 'react';
import { FormDialog, FormField, SelectField, useForm } from '@qodalis/console-kit';
import type { SiteScript, SiteScriptPreset } from '@qodalis/site-engine';
import type { PageSummary } from './api';
import { useI18n, type MessageKey } from './i18n';
import { CATEGORIES, fieldOf, formFrom, problemMessage, scriptFrom, scriptIssues, type PagesMode, type ScriptForm } from './scriptsView';
import { INPUT, TEXTAREA, Check } from './ui';

/**
 * One script: its name, what it loads (a preset's few values, an https address with its attributes, or custom code), where on the page, on which pages and under which consent category.
 * Save is disabled while the engine's check (the one the server runs) finds anything; the first message of each field is shown under it.
 */
export default function ScriptDialog({ script, isNew, preset, scripts, pages, onSave, onClose }: {
  script: SiteScript;
  isNew: boolean;
  preset?: SiteScriptPreset;
  scripts: readonly SiteScript[];
  pages: readonly PageSummary[];
  onSave: (script: SiteScript) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const index = isNew ? scripts.length : scripts.findIndex(s => s.id === script.id);
  const pageIds = useMemo(() => pages.map(p => p.id), [pages]);
  const form = useForm<ScriptForm>({
    initial: formFrom(script, preset),
    validate: values => {
      const candidate = scriptFrom(script, values);
      const list = isNew ? [...scripts, candidate] : scripts.map(s => (s.id === script.id ? candidate : s));
      const out: Partial<Record<keyof ScriptForm, string>> = {};
      for (const issue of scriptIssues(list, pageIds).get(index) ?? []) {
        const field = fieldOf(issue.path);
        // The engine's check speaks English: the message is chosen by its stable code, and the engine's own text is only the fallback for a code this Console does not know
        const known = problemMessage(issue, preset);
        if (field && !out[field]) out[field] = known ? t(known.key, known.params) : issue.message;
      }
      return out;
    },
  });
  const v = form.values;
  // The message of a field the form does not draw itself, once the person touched it or tried to save
  const shown = (name: keyof ScriptForm) => { const e = form.errors[name]; return typeof e === 'string' && (form.touched.has(name) || form.submitted) ? e : null; };
  const labels: Partial<Record<keyof ScriptForm, string>> = { name: t('site.scripts.name'), src: t('site.scripts.src'), code: t('site.scripts.code'), pageIds: t('site.scripts.pages'), values: preset?.label ?? t('site.scripts.values') };
  const flip = (id: string) => { form.setValue('pageIds', v.pageIds.includes(id) ? v.pageIds.filter(x => x !== id) : [...v.pageIds, id]); form.touch('pageIds'); };
  const title = isNew ? t('site.scripts.addTitle', { kind: script.kind === 'preset' ? (preset?.label ?? '') : t(`site.scripts.kind.${script.kind}` as MessageKey) }) : t('site.scripts.editTitle', { name: script.name });

  return (
    <FormDialog onClose={onClose} size="lg" title={title} form={form} labels={labels} submitLabel={t('site.scripts.save')} onSubmit={async values => { await onSave(scriptFrom(script, values)); }}>
      {preset && <p className="text-xs text-muted">{preset.description} <span className="text-subtle">{t('site.scripts.talksTo', { hosts: preset.hosts.join(', ') })}</span></p>}
      <FormField form={form} name="name" label={t('site.scripts.name')} required>{p => <input {...p} className={INPUT} autoComplete="off" autoFocus />}</FormField>

      {script.kind === 'preset' && preset && (
        <fieldset className="space-y-3">
          {preset.values.map(value => (
            <label key={value.name} className="block text-xs text-muted">
              <span className="mb-1 block">{value.label}{value.required ? ' *' : ''}</span>
              <input className={INPUT} value={v.values[value.name] ?? ''} placeholder={value.example} autoComplete="off" spellCheck={false} onChange={e => { form.setValue('values', { ...v.values, [value.name]: e.target.value }); form.touch('values'); }} />
            </label>
          ))}
          {shown('values') && <p role="alert" className="text-xs text-error">{shown('values')}</p>}
        </fieldset>
      )}

      {script.kind === 'external' && (
        <>
          <FormField form={form} name="src" label={t('site.scripts.src')} hint={t('site.scripts.srcHint')} required>{p => <input {...p} className={INPUT} placeholder="https://example.com/widget.js" autoComplete="off" spellCheck={false} inputMode="url" />}</FormField>
          <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <legend className="mb-1 text-xs text-muted">{t('site.scripts.attributes')}</legend>
            {(['async', 'defer', 'module'] as const).map(a => (
              <Check key={a} label={t(`site.scripts.attr.${a}` as MessageKey)} checked={v[a]} onChange={on => form.setValue(a, on)} />
            ))}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField form={form} name="crossorigin" label={t('site.scripts.crossorigin')} options={[{ value: '', label: t('site.scripts.crossorigin.none') }, { value: 'anonymous', label: 'anonymous' }, { value: 'use-credentials', label: 'use-credentials' }]} />
            <FormField form={form} name="integrity" label={t('site.scripts.integrity')} hint={t('site.scripts.integrityHint')}>{p => <input {...p} className={`${INPUT} font-mono`} placeholder="sha384-…" autoComplete="off" spellCheck={false} />}</FormField>
          </div>
        </>
      )}

      {script.kind === 'code' && (
        <FormField form={form} name="code" label={t('site.scripts.code')} hint={t('site.scripts.codeHint')} required>{p => <textarea {...p} rows={10} className={`${TEXTAREA} resize-y`} spellCheck={false} autoComplete="off" />}</FormField>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField form={form} name="placement" label={t('site.scripts.placement')} options={[{ value: 'head', label: t('site.scripts.placement.head') }, { value: 'bodyEnd', label: t('site.scripts.placement.bodyEnd') }]} />
        <SelectField form={form} name="consent" label={t('site.scripts.consent')} hint={t('site.scripts.consentHint')} options={[{ value: 'none', label: t('site.scripts.consent.none') }, ...CATEGORIES.map(c => ({ value: c, label: t(`site.scripts.consent.${c}` as MessageKey) }))]} />
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs text-muted">{t('site.scripts.pages')}</legend>
        <div role="radiogroup" aria-label={t('site.scripts.pages')} className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {(['all', 'only', 'except'] as PagesMode[]).map(m => (
            <label key={m} className="flex items-center gap-2"><input type="radio" name="pagesMode" checked={v.pagesMode === m} onChange={() => form.setValue('pagesMode', m)} />{t(`site.scripts.pages.${m}` as MessageKey)}</label>
          ))}
        </div>
        {v.pagesMode !== 'all' && (
          <ul aria-label={t('site.scripts.pagesList')} className="grid max-h-48 gap-1.5 overflow-y-auto sm:grid-cols-2">
            {pages.map(p => (
              <li key={p.id}>
                <div className="flex items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-control-hover">
                  <Check label={p.title} checked={v.pageIds.includes(p.id)} onChange={() => flip(p.id)} />
                  <span className="ml-auto shrink-0 font-mono text-xs text-subtle">{p.path}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {shown('pageIds') && <p role="alert" className="text-xs text-error">{shown('pageIds')}</p>}
      </fieldset>

      <Check label={t('site.scripts.enabled')} checked={v.enabled} onChange={on => form.setValue('enabled', on)} />
    </FormDialog>
  );
}
