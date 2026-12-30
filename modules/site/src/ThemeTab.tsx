import { useEffect, useMemo, useRef, useState } from 'react';
import { ErrorState, FormField, SelectField, SkeletonText, SubmitButton, useApi, useAsync, useConsole, useForm } from '@qodalis/console-kit';
import { defaultTheme, renderPreview } from '@qodalis/site-engine';
import { errorBody, getDraftBundle, updateSite } from './api';
import { useI18n, type MessageKey } from './i18n';
import { useFieldErrorText } from './errors';
import PreviewFrame from './PreviewFrame';
import type { TabProps } from './SitePanel';
import { Screen } from './layout';
import {
  contrastWarnings, FONT_KEYS, formatRatio, PALETTE_KEYS, SCALES, themeFormFrom, themeFrom, themePreviewBundle, themeProblems, toColorInput, type ThemeForm,
} from './themeView';
import { BUTTON, CARD, INPUT } from './ui';
import CurrentTheme from './CurrentTheme';

const DEBOUNCE_MS = 200;
type ColorName = `colors.${string}` | `darkColors.${string}`;

/** The theme tokens of the site (`site:design` to change them) with a live preview of the home page and contrast warnings. */
export default function ThemeTab({ site, can, reloadSite, params, go }: TabProps) {
  const { t } = useI18n();
  const fieldText = useFieldErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const editable = can.design;
  const form = useForm<ThemeForm>({
    initial: themeFormFrom(site.theme),
    validate: values => {
      const problems = themeProblems(themeFrom(values));
      const out: Partial<Record<keyof ThemeForm, string>> = {};
      for (const [path, code] of Object.entries(problems)) {
        const range = path === 'radius' ? [0, 24] : path === 'containerWidth' ? [960, 1440] : null;
        out[path as keyof ThemeForm] = code === 'out_of_range' && range ? t('site.theme.problem.range', { min: range[0], max: range[1] }) : t(path.includes('.') ? 'site.theme.problem.color' : 'site.theme.problem.invalid');
      }
      return out;
    },
  });
  const theme = useMemo(() => themeFrom(form.values), [form.values]);
  const bundle = useAsync(() => getDraftBundle(api, site.id), [api, site.id]);
  const valid = form.valid;

  // The site changed under the form (a theme applied, undone or reset, or a save): the form and the sample show what is stored now
  const seenRevision = useRef(site.revision);
  useEffect(() => {
    if (seenRevision.current === site.revision) return;
    seenRevision.current = site.revision;
    form.reset(themeFormFrom(site.theme));
    bundle.refetch();
    // `form` and `bundle` are re-created every render; the stored revision decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site.revision]);

  // The preview: debounced, only for a valid theme, never throws
  const [html, setHtml] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [previewDark, setPreviewDark] = useState(false);
  useEffect(() => {
    if (!bundle.data || !valid) return;
    const timer = setTimeout(() => {
      try {
        setHtml(renderPreview(themePreviewBundle(bundle.data!.bundle, theme, { dark: previewDark && theme.darkMode === 'auto' }), site.homePageId));
        setPreviewError(false);
      } catch {
        setPreviewError(true);
      }
    }, html === null ? 0 : DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // `html` only decides the first delay
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundle.data, theme, valid, site.homePageId, previewDark]);

  const warnings = valid ? contrastWarnings(theme) : [];

  const save = async () => {
    try {
      const updated = await updateSite(api, site.id, { theme });
      form.reset(themeFormFrom(updated.theme));
      notify(t('site.theme.saved'), 'success');
      reloadSite();
    } catch (err) {
      const body = errorBody(err);
      if (body?.status === 400 && body.field && body.field in form.values) {
        form.setServerError(body.field as keyof ThemeForm, fieldText(err));
        return;
      }
      throw err;
    }
  };

  const color = (prefix: 'colors' | 'darkColors', key: (typeof PALETTE_KEYS)[number]) => {
    const name = `${prefix}.${key}` as keyof ThemeForm;
    const label = prefix === 'colors' ? t(`site.theme.color.${key}` as MessageKey) : t('site.theme.darkColor', { name: t(`site.theme.color.${key}` as MessageKey) });
    return (
      <FormField key={name} form={form} name={name} label={label}>
        {p => (
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label={t('site.theme.picker', { name: label })}
              value={toColorInput(p.value)}
              disabled={!editable}
              onChange={e => form.setValue(name, e.target.value)}
              className="h-8 w-10 shrink-0 cursor-pointer rounded border border-field-border bg-field p-0.5 disabled:cursor-not-allowed"
            />
            <input {...p} className={`${INPUT} font-mono`} disabled={!editable} autoComplete="off" spellCheck={false} placeholder="#rrggbb" />
          </div>
        )}
      </FormField>
    );
  };

  const options = (values: readonly string[], prefix: string) => values.map(value => ({ value, label: t(`site.theme.${prefix}.${value}` as MessageKey) }));
  const labels: Partial<Record<keyof ThemeForm, string>> = { radius: t('site.theme.radius'), containerWidth: t('site.theme.containerWidth') };
  for (const key of PALETTE_KEYS) {
    labels[`colors.${key}` as ColorName as keyof ThemeForm] = t(`site.theme.color.${key}` as MessageKey);
    labels[`darkColors.${key}` as ColorName as keyof ThemeForm] = t('site.theme.darkColor', { name: t(`site.theme.color.${key}` as MessageKey) });
  }

  return (
    <Screen width="list">
    <CurrentTheme site={site} canDesign={can.design} canExport={can.design && !!can.themes} reloadSite={reloadSite} preselect={can.design ? params.get('change') : null} onPreselected={() => go({ change: undefined })} />
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="min-w-0 max-w-[880px] space-y-6">
        {!editable && <p role="note" className={`${CARD} px-3 py-2 text-xs text-muted`}>{t('site.theme.readOnly')}</p>}
        <fieldset className="space-y-3" disabled={!editable}>
          <legend className="text-sm font-medium text-heading mb-2">{t('site.theme.palette')}</legend>
          <div className="grid gap-3 sm:grid-cols-2">{PALETTE_KEYS.map(key => color('colors', key))}</div>
        </fieldset>

        {warnings.length > 0 && (
          <ul aria-label={t('site.theme.contrast')} data-testid="contrast-warnings" className="space-y-1">
            {warnings.filter(w => w.palette === 'light').map(w => (
              <li key={`l-${w.pair}`} className="text-xs text-warning">{t(`site.theme.contrast.${w.pair}` as MessageKey, { ratio: formatRatio(w.ratio) })}</li>
            ))}
            {warnings.filter(w => w.palette === 'dark').map(w => (
              <li key={`d-${w.pair}`} className="text-xs text-warning">{t(`site.theme.contrastDark.${w.pair}` as MessageKey, { ratio: formatRatio(w.ratio) })}</li>
            ))}
          </ul>
        )}

        <SelectField form={form} name="darkMode" label={t('site.theme.darkMode')} hint={t('site.theme.darkModeHint')} disabled={!editable} options={options(['off', 'auto'], 'darkMode')} />
        {form.values.darkMode === 'auto' && (
          <fieldset className="space-y-3" disabled={!editable}>
            <legend className="text-sm font-medium text-heading mb-2">{t('site.theme.darkPalette')}</legend>
            <div className="grid gap-3 sm:grid-cols-2">{PALETTE_KEYS.map(key => color('darkColors', key))}</div>
          </fieldset>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField form={form} name="fontBody" label={t('site.theme.fontBody')} disabled={!editable} options={options(FONT_KEYS, 'font')} />
          <SelectField form={form} name="fontHeading" label={t('site.theme.fontHeading')} disabled={!editable} options={options(FONT_KEYS, 'font')} />
          <SelectField form={form} name="scale" label={t('site.theme.scale')} disabled={!editable} options={options(SCALES, 'scale')} />
          <SelectField form={form} name="buttonStyle" label={t('site.theme.buttonStyle')} disabled={!editable} options={options(['solid', 'outline'], 'buttonStyle')} />
          <FormField form={form} name="radius" label={t('site.theme.radius')} hint={t('site.theme.radiusHint')}>
            {p => (
              <div className="flex items-center gap-2">
                <input type="range" min={0} max={24} step={1} aria-label={t('site.theme.radiusSlider')} value={Number(p.value) || 0} disabled={!editable} onChange={e => form.setValue('radius', e.target.value)} className="min-w-0 flex-1 accent-primary" />
                <input {...p} type="number" min={0} max={24} step={1} inputMode="numeric" disabled={!editable} className={`${INPUT} !w-20`} />
              </div>
            )}
          </FormField>
          <FormField form={form} name="containerWidth" label={t('site.theme.containerWidth')} hint={t('site.theme.containerWidthHint')}>
            {p => (
              <div className="flex items-center gap-2">
                <input type="range" min={960} max={1440} step={10} aria-label={t('site.theme.containerWidthSlider')} value={Number(p.value) || 960} disabled={!editable} onChange={e => form.setValue('containerWidth', e.target.value)} className="min-w-0 flex-1 accent-primary" />
                <input {...p} type="number" min={960} max={1440} step={10} inputMode="numeric" disabled={!editable} className={`${INPUT} !w-24`} />
              </div>
            )}
          </FormField>
        </div>

        {form.submitError && <p role="alert" className="text-sm text-error break-words">{form.submitError}</p>}
        {editable && (
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton form={form} labels={labels} requireDirty savingLabel={t('site.theme.saving')}>{t('site.theme.save')}</SubmitButton>
            <button type="button" className={BUTTON} disabled={form.saving} onClick={() => form.setValues(themeFormFrom(defaultTheme))}>{t('site.theme.reset')}</button>
          </div>
        )}
      </form>

      <section aria-label={t('site.theme.preview')} className="min-w-0 lg:sticky lg:top-4 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-heading">{t('site.theme.preview')}</h3>
          {theme.darkMode === 'auto' && (
            <div role="group" aria-label={t('site.theme.previewColors')} className="inline-flex rounded-lg border border-border overflow-hidden">
              {([false, true] as const).map(dark => (
                <button key={String(dark)} type="button" aria-pressed={previewDark === dark} onClick={() => setPreviewDark(dark)}
                  className={`px-3 py-1 text-xs ${previewDark === dark ? 'bg-primary text-on-primary' : 'bg-control text-text hover:bg-control-hover'}`}>
                  {t(dark ? 'site.theme.previewDark' : 'site.theme.previewLight')}
                </button>
              ))}
            </div>
          )}
        </div>
        {bundle.error && !bundle.data ? (
          <ErrorState compact title={t('site.theme.previewFailed')} error={bundle.error} onRetry={bundle.refetch} />
        ) : !bundle.data || (html === null && valid && !previewError) ? (
          <SkeletonText lines={6} label={t('site.theme.previewLoading')} />
        ) : html === null ? (
          <p className="text-xs text-muted" role="status">{t('site.theme.previewInvalid')}</p>
        ) : (
          <>
            {!valid && <p className="text-xs text-muted" role="status">{t('site.theme.previewInvalid')}</p>}
            {previewError && <p className="text-xs text-error" role="alert">{t('site.theme.previewFailed')}</p>}
            <PreviewFrame html={html} title={t('site.theme.previewTitle')} />
          </>
        )}
      </section>
    </div>
    </Screen>
  );
}
