import { useState } from 'react';
import { FormDialog, FormField, Modal, custom, maxLength, required, useApi, useAsync, useConsole, useForm, downloadBlob } from '@qodalis/console-kit';
import { errorBody, getAllPages, getAllParts, type Site } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import ThemeNotices from './ThemeNotices';
import { downloadTheme, exportAsTheme, type ThemeExported } from './themesApi';
import { BUTTON, INPUT, PRIMARY_BUTTON, TEXTAREA } from './ui';
import { slugOf } from './NewSiteDialog';

type Values = { id: string; name: string; version: string; author: string; description: string; licence: string; pages: string[]; sections: string[]; replace: boolean };

const ID = /^[a-z][a-z0-9-]{1,39}$/;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/**
 * "Download this site as a theme": the id, name, version and author of the new theme, which pages and shared sections to take, and an optional licence. The server builds the package from the
 * site's look, installs it with the other themes and answers with notices (an included font, left-out pictures); then the zip can be downloaded.
 */
export default function ExportThemeDialog({ site, onClose }: { site: Site; onClose: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { fetch, notify } = useConsole();
  const errorText = useErrorText();
  const pages = useAsync(() => getAllPages(api, site.id), [api, site.id]);
  const parts = useAsync(() => getAllParts(api, site.id, 'shared'), [api, site.id]);
  const [done, setDone] = useState<ThemeExported | null>(null);
  const [exists, setExists] = useState(false);
  const form = useForm<Values>({
    initial: { id: slugOf(site.name).slice(0, 40), name: site.name, version: '1.0.0', author: '', description: '', licence: '', pages: [], sections: [], replace: false },
    rules: {
      id: [required(), custom<string, Values>(v => (ID.test(v) && v !== 'base' ? null : t('site.themes.export.idInvalid')))],
      name: [required(), maxLength(100)],
      version: [required(), custom<string, Values>(v => (VERSION.test(v) ? null : t('site.themes.export.versionInvalid')))],
      author: [required(), maxLength(100)],
      description: [maxLength(500)],
      licence: [maxLength(8000)],
    },
  });
  // Every page of the site starts ticked (once loaded)
  const [seeded, setSeeded] = useState(false);
  if (!seeded && pages.data) {
    setSeeded(true);
    form.setValue('pages', pages.data.map(p => p.id));
  }
  const flip = (name: 'pages' | 'sections', id: string) => form.setValue(name, form.values[name].includes(id) ? form.values[name].filter(x => x !== id) : [...form.values[name], id]);

  const save = async (v: Values) => {
    try {
      setDone(await exportAsTheme(api, site.id, {
        id: v.id, name: v.name.trim(), version: v.version, author: v.author.trim(),
        ...(v.description.trim() ? { description: v.description.trim() } : {}), ...(v.licence.trim() ? { licence: v.licence.trim() } : {}),
        pages: v.pages, sections: v.sections, ...(v.replace ? { replace: true } : {}),
      }));
    } catch (err) {
      const body = errorBody(err);
      if (body?.code === 'theme_exists') {
        setExists(true);
        form.setServerError('id', t('site.themes.export.exists'));
      } else if (body?.status === 400 && body.field && body.field in form.values) form.setServerError(body.field as keyof Values, errorText(err));
      else form.setSubmitError(errorText(err));
    }
  };

  const download = async (id: string, version: string) => {
    try {
      downloadBlob(await downloadTheme(fetch, id), `${id}-${version}.zip`);
    } catch (err) {
      notify(`${t('site.themes.download.failed', { name: id })}: ${errorText(err)}`, 'error');
    }
  };

  if (done) {
    return (
      <Modal open size="md" title={t('site.themes.export.doneTitle')} onClose={onClose}
        actions={<><button type="button" className={BUTTON} onClick={onClose}>{t('site.themes.details.close')}</button><button type="button" className={PRIMARY_BUTTON} onClick={() => void download(done.id, done.version)}>{t('site.themes.export.download')}</button></>}>
        <div className="space-y-3">
          <p className="text-sm text-text">{t('site.themes.export.doneText', { name: done.name, version: done.version })}</p>
          <ThemeNotices notices={done.warnings ?? []} label={t('site.themes.export.notices')} />
        </div>
      </Modal>
    );
  }

  return (
    <FormDialog onClose={onClose} size="lg" title={t('site.themes.export.title')} form={form} onSubmit={save} submitLabel={t('site.themes.export.submit')} submitDisabled={pages.loading && !pages.data}
      labels={{ id: t('site.themes.export.id'), name: t('site.themes.export.name'), version: t('site.themes.export.version'), author: t('site.themes.export.author'), description: t('site.themes.export.description'), licence: t('site.themes.export.licence') }}>
      <p className="text-sm text-muted">{t('site.themes.export.intro')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField form={form} name="id" label={t('site.themes.export.id')} hint={t('site.themes.export.idHint')} required>{p => <input {...p} className={INPUT} autoComplete="off" spellCheck={false} />}</FormField>
        <FormField form={form} name="name" label={t('site.themes.export.name')} required>{p => <input {...p} className={INPUT} autoComplete="off" />}</FormField>
        <FormField form={form} name="version" label={t('site.themes.export.version')} required>{p => <input {...p} className={INPUT} autoComplete="off" spellCheck={false} />}</FormField>
        <FormField form={form} name="author" label={t('site.themes.export.author')} required>{p => <input {...p} className={INPUT} autoComplete="name" />}</FormField>
      </div>
      <FormField form={form} name="description" label={t('site.themes.export.description')}>{p => <textarea {...p} rows={2} className={`${INPUT} resize-y`} />}</FormField>
      <PickList legend={t('site.themes.export.pages')} loading={pages.loading && !pages.data} empty={t('site.themes.export.noPages')} items={(pages.data ?? []).map(p => ({ id: p.id, label: p.title, hint: p.path }))} chosen={form.values.pages} onFlip={id => flip('pages', id)} />
      {(parts.data?.length ?? 0) > 0 && <PickList legend={t('site.themes.export.sections')} loading={false} empty="" items={(parts.data ?? []).map(p => ({ id: p.id, label: p.name }))} chosen={form.values.sections} onFlip={id => flip('sections', id)} />}
      <FormField form={form} name="licence" label={t('site.themes.export.licence')} hint={t('site.themes.export.licenceHint')}>{p => <textarea {...p} rows={3} className={`${TEXTAREA} resize-y`} />}</FormField>
      {exists && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.values.replace} onChange={e => form.setValue('replace', e.target.checked)} />{t('site.themes.export.replace')}</label>}
      <p className="text-xs text-muted">{t('site.themes.export.notIncluded')}</p>
    </FormDialog>
  );
}

function PickList({ legend, items, chosen, onFlip, loading, empty }: { legend: string; items: Array<{ id: string; label: string; hint?: string }>; chosen: string[]; onFlip: (id: string) => void; loading: boolean; empty: string }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1 text-sm font-medium text-heading">{legend}</legend>
      {loading ? <div role="status" className="h-16 animate-pulse rounded-lg bg-control/40" /> : items.length === 0 ? <p className="text-xs text-muted">{empty}</p> : (
        <ul className="grid max-h-48 gap-1.5 overflow-y-auto sm:grid-cols-2">
          {items.map(i => (
            <li key={i.id}>
              <label className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-control-hover">
                <input type="checkbox" checked={chosen.includes(i.id)} onChange={() => onFlip(i.id)} />
                <span className="min-w-0 truncate">{i.label}</span>
                {i.hint && <span className="ml-auto shrink-0 font-mono text-xs text-subtle">{i.hint}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
