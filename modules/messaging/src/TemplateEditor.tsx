import { useEffect, useMemo, useState } from 'react';
import { Badge, ErrorState, ExtensionLink, FormField, SkeletonPage, SubmitButton, custom, errorText, required, useApi, useAsync, useConfirm, useConsole, useForm } from '@qodalis/console-kit';
import { previewTemplate, resetTemplate, saveTemplate, testTemplate, getTemplate, type Channel, type Rendered, type Template } from './api';
import { parseJson, sampleData, syntaxProblem, type Abilities, type SyntaxProblem } from './messagingView';
import { useI18n, type MessageKey } from './i18n';
import HtmlFrame from './HtmlFrame';
import { BUTTON, CARD, INPUT, TEXTAREA } from './ui';

interface Ref { key: string; channel: Channel; language: string }

/** Loads the template, then edits it. */
export default function TemplateEditor({ templateRef, can, onClose }: { templateRef: Ref; can: Abilities; onClose: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const loaded = useAsync(() => getTemplate(api, templateRef), [api, templateRef.key, templateRef.channel, templateRef.language]);
  if (loaded.loading && !loaded.data) return <SkeletonPage label={t('messaging.loading')} />;
  if (!loaded.data) return <ErrorState title={t('messaging.templates.loadOneFailed')} error={loaded.error} onRetry={loaded.refetch} />;
  return <EditorBody key={`${loaded.data.version}:${loaded.data.isDefault}`} template={loaded.data} can={can} onClose={onClose} reload={loaded.refetch} />;
}

function EditorBody({ template, can, onClose, reload }: { template: Template; can: Abilities; onClose: () => void; reload: () => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const ref: Ref = { key: template.key, channel: template.channel, language: template.language };
  const email = template.channel === 'email';
  const [problem, setProblem] = useState<SyntaxProblem | null>(null);
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<string[]>([]);
  const [initial] = useState(() => ({ subject: template.subject ?? '', text: template.text ?? '', html: template.html ?? '' }));
  const problemText = (p: SyntaxProblem) => `${p.message}${p.line !== undefined ? ` — ${t('messaging.editor.position', { line: p.line, column: p.column ?? 1 })}` : ''}`;
  // A syntax error the preview or the save reported stops saving until the text changes: on the field the server named, else on the text
  const form = useForm({
    initial,
    validate: () => (problem ? { [problem.field ?? 'text']: problemText(problem) } : {}),
  });
  const source = form.values;
  // The test send: the recipient is required and the sample data must be JSON (the data does not block Save)
  const testForm = useForm({
    initial: { to: '', data: JSON.stringify(sampleData(template.subject, template.text, template.html), null, 2) },
    rules: {
      to: required(),
      data: custom<string>(value => {
        const parsed = parseJson(value);
        return parsed.ok ? null : t('messaging.editor.invalidJson', { message: parsed.message });
      }),
    },
  });
  const data = useMemo(() => parseJson(testForm.values.data), [testForm.values.data]);
  const dirty = form.dirty;
  const showAll = form.showAll;
  // A reported problem is shown at once, not only after the field loses focus
  useEffect(() => {
    if (problem) showAll();
  }, [problem, showAll]);

  // The preview follows the text, 400 ms after typing stops; a syntax error shows with its position
  const dataKey = data.ok ? JSON.stringify(data.value) : null;
  useEffect(() => {
    if (dataKey === null) return;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const result = await previewTemplate(api, { source, channel: template.channel, language: template.language, data: JSON.parse(dataKey) });
        if (!live) return;
        setRendered(result);
        setPreviewError(null);
        setProblem(null);
      } catch (err) {
        if (!live) return;
        const syntax = syntaxProblem(err, source);
        if (syntax) setProblem(syntax);
        else setPreviewError(errorText(err));
      }
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, source, dataKey, template.channel, template.language]);

  const save = async () => {
    try {
      await saveTemplate(api, ref, source);
      notify(t('messaging.editor.saved'), 'success');
      reload();
    } catch (err) {
      const syntax = syntaxProblem(err, source);
      if (syntax) setProblem(syntax);
      else notify(errorText(err), 'error');
    }
  };

  const reset = () =>
    void confirm({
      title: t('messaging.editor.resetTitle'),
      message: t('messaging.editor.resetMessage'),
      confirmLabel: t('messaging.editor.reset'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await resetTemplate(api, ref);
          notify(t('messaging.editor.resetDone'), 'success');
          reload();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  const sendTest = async ({ to }: { to: string }) => {
    if (!data.ok) return;
    try {
      const { id, ids } = await testTemplate(api, { ...ref, data: data.value, to: to.trim() });
      setSentIds(ids && ids.length > 0 ? ids : [id]);
      notify(t('messaging.editor.testQueued', { id }), 'success');
    } catch (err) {
      notify(errorText(err), 'error');
    }
  };

  return (
    <div className="space-y-4" data-testid="template-editor">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} onClick={onClose}>← {t('messaging.back')}</button>
        <h3 className="text-base font-semibold text-heading font-mono min-w-0 truncate">{template.key}</h3>
        <Badge variant="neutral">{t(`messaging.channel.${template.channel}` as MessageKey)} · {template.language}</Badge>
        <Badge variant={template.isDefault ? 'neutral' : 'info'}>{template.isDefault ? t('messaging.templates.default') : t('messaging.templates.customised')}</Badge>
        <span className="text-xs text-subtle">v{template.version}{template.updatedAt ? ` · ${formatDate(template.updatedAt)}` : ''}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {can.manage && !template.isDefault && <button type="button" className={BUTTON} onClick={reset}>{t('messaging.editor.reset')}</button>}
          {can.manage && <SubmitButton form={form} requireDirty savingLabel={t('messaging.saving')} labels={{ subject: t('messaging.editor.subject'), text: t('messaging.editor.text'), html: t('messaging.editor.html') }}>{t('messaging.save')}</SubmitButton>}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="space-y-3 min-w-0">
          {email && <FormField form={form} name="subject" label={t('messaging.editor.subject')}>{f => <input {...f} className={INPUT} disabled={!can.manage} autoComplete="off" />}</FormField>}
          <FormField form={form} name="text" label={t('messaging.editor.text')}>{f => <textarea {...f} rows={email ? 8 : 12} className={`${TEXTAREA} resize-y`} disabled={!can.manage} spellCheck={false} />}</FormField>
          {email && <FormField form={form} name="html" label={t('messaging.editor.html')}>{f => <textarea {...f} rows={12} className={`${TEXTAREA} resize-y`} disabled={!can.manage} spellCheck={false} />}</FormField>}
          <p className="text-xs text-subtle">{t('messaging.editor.syntaxHint')}</p>
        </form>

        <div className="space-y-3 min-w-0">
          <FormField form={testForm} name="data" label={t('messaging.editor.sampleData')}>
            {f => <textarea {...f} onChange={e => { testForm.touch('data'); f.onChange(e); }} rows={6} className={`${TEXTAREA} resize-y`} spellCheck={false} />}
          </FormField>
          <section className={`${CARD} p-3 space-y-3`} aria-label={t('messaging.editor.preview')}>
            <h4 className="text-sm font-medium text-heading">{t('messaging.editor.preview')}</h4>
            {previewError && <p role="alert" className="text-xs text-error break-words">{previewError}</p>}
            {rendered ? (
              <div className="space-y-3" data-testid="preview">
                {email && <p className="text-sm text-heading font-medium break-words" data-testid="preview-subject">{rendered.subject}</p>}
                {rendered.html ? <HtmlFrame html={rendered.html} title={t('messaging.detail.htmlTitle')} className="h-[22rem]" /> : null}
                {rendered.text && <pre className="text-xs text-text whitespace-pre-wrap break-words font-sans bg-control rounded-lg p-3" data-testid="preview-text">{rendered.text}</pre>}
              </div>
            ) : !previewError && !problem ? <p className="text-xs text-subtle">{t('messaging.loading')}</p> : null}
          </section>
          {can.manage && (
            <section className={`${CARD} p-3 space-y-2`} aria-label={t('messaging.editor.test')}>
              <h4 className="text-sm font-medium text-heading">{t('messaging.editor.test')}</h4>
              <form id={testForm.formId} onSubmit={testForm.handleSubmit(sendTest)} noValidate className="flex flex-wrap items-end gap-2">
                <FormField form={testForm} name="to" label={t('messaging.editor.testTo')} className="flex-1 min-w-[12rem]">{f => <input {...f} className={INPUT} autoComplete="off" />}</FormField>
                <SubmitButton form={testForm} className={BUTTON} disabled={dirty || !data.ok} savingLabel={t('messaging.editor.sendTest')} labels={{ to: t('messaging.editor.testTo') }}>{t('messaging.editor.sendTest')}</SubmitButton>
              </form>
              {dirty && <p className="text-xs text-subtle">{t('messaging.editor.saveFirst')}</p>}
              {sentIds.length > 0 && (
                <ul className="text-xs space-y-1" data-testid="test-ids">
                  {sentIds.map(id => (
                    <li key={id}><ExtensionLink to={`/?message=${encodeURIComponent(id)}`} className="text-accent hover:underline">{t('messaging.editor.openMessage', { id })}</ExtensionLink></li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>
      {dialog}
    </div>
  );
}
