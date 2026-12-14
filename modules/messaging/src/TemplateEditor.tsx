import { useEffect, useMemo, useState } from 'react';
import { Badge, ErrorState, ExtensionLink, SkeletonPage, errorText, useApi, useAsync, useConfirm, useConsole } from '@qodalis/console-kit';
import { previewTemplate, resetTemplate, saveTemplate, testTemplate, getTemplate, type Channel, type Rendered, type Template } from './api';
import { parseJson, sampleData, syntaxProblem, type Abilities, type SyntaxProblem } from './messagingView';
import { useI18n, type MessageKey } from './i18n';
import HtmlFrame from './HtmlFrame';
import { BUTTON, CARD, Field, INPUT, PRIMARY_BUTTON, TEXTAREA } from './ui';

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
  const [source, setSource] = useState({ subject: template.subject ?? '', text: template.text ?? '', html: template.html ?? '' });
  const [dataText, setDataText] = useState(() => JSON.stringify(sampleData(template.subject, template.text, template.html), null, 2));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<SyntaxProblem | null>(null);
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [testTo, setTestTo] = useState('');
  const [sending, setSending] = useState(false);
  const [sentIds, setSentIds] = useState<string[]>([]);
  const dirty = source.subject !== (template.subject ?? '') || source.text !== (template.text ?? '') || source.html !== (template.html ?? '');
  const data = useMemo(() => parseJson(dataText), [dataText]);
  const fieldProblem = (field: 'subject' | 'text' | 'html'): string | null =>
    problem?.field === field ? `${problem.message}${problem.line !== undefined ? ` — ${t('messaging.editor.position', { line: problem.line, column: problem.column ?? 1 })}` : ''}` : null;
  const set = (k: keyof typeof source, v: string) => setSource(prev => ({ ...prev, [k]: v }));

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
    setSaving(true);
    try {
      await saveTemplate(api, ref, source);
      notify(t('messaging.editor.saved'), 'success');
      reload();
    } catch (err) {
      const syntax = syntaxProblem(err, source);
      if (syntax) setProblem(syntax);
      else notify(errorText(err), 'error');
    } finally {
      setSaving(false);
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

  const sendTest = async () => {
    if (!data.ok) return;
    setSending(true);
    try {
      const { id, ids } = await testTemplate(api, { ...ref, data: data.value, to: testTo.trim() });
      setSentIds(ids && ids.length > 0 ? ids : [id]);
      notify(t('messaging.editor.testQueued', { id }), 'success');
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setSending(false);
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
          {can.manage && <button type="button" className={PRIMARY_BUTTON} disabled={saving || !dirty} onClick={() => void save()}>{saving ? t('messaging.saving') : t('messaging.save')}</button>}
        </div>
      </div>

      {problem && !problem.field && (
        <div role="alert" data-testid="syntax-error" className="rounded-xl border border-error/30 bg-error/[0.06] p-3 text-sm">
          <p className="font-medium text-error">{t('messaging.editor.syntaxError')}</p>
          <p className="text-text break-words">{problem.message}</p>
          {problem.line !== undefined && <p className="text-xs text-muted">{t('messaging.editor.position', { line: problem.line, column: problem.column ?? 1 })}</p>}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 min-w-0">
          {email && <Field label={t('messaging.editor.subject')} error={fieldProblem('subject')}><input value={source.subject} onChange={e => set('subject', e.target.value)} className={INPUT} disabled={!can.manage} autoComplete="off" /></Field>}
          <Field label={t('messaging.editor.text')} error={fieldProblem('text')}><textarea value={source.text} onChange={e => set('text', e.target.value)} rows={email ? 8 : 12} className={`${TEXTAREA} resize-y`} disabled={!can.manage} spellCheck={false} /></Field>
          {email && <Field label={t('messaging.editor.html')} error={fieldProblem('html')}><textarea value={source.html} onChange={e => set('html', e.target.value)} rows={12} className={`${TEXTAREA} resize-y`} disabled={!can.manage} spellCheck={false} /></Field>}
          <p className="text-xs text-subtle">{t('messaging.editor.syntaxHint')}</p>
        </div>

        <div className="space-y-3 min-w-0">
          <Field label={t('messaging.editor.sampleData')} error={data.ok ? null : t('messaging.editor.invalidJson', { message: data.message })}>
            <textarea value={dataText} onChange={e => setDataText(e.target.value)} rows={6} className={`${TEXTAREA} resize-y`} spellCheck={false} />
          </Field>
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
              <div className="flex flex-wrap items-end gap-2">
                <Field label={t('messaging.editor.testTo')} className="flex-1 min-w-[12rem]"><input value={testTo} onChange={e => setTestTo(e.target.value)} className={INPUT} autoComplete="off" /></Field>
                <button type="button" className={BUTTON} disabled={sending || !testTo.trim() || !data.ok || dirty} onClick={() => void sendTest()}>{t('messaging.editor.sendTest')}</button>
              </div>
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
