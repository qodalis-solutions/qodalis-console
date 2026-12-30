import { useId, type ReactNode } from 'react';
import { Select, Switch } from '@qodalis/console-kit';
import { PAGE_LAYOUTS, type PageLayout } from '../api';
import { useI18n } from '../i18n';
import { INPUT, TEXTAREA } from '../ui';
import MediaPicker from '../pickers/MediaPicker';
import { SLUG_MAX, TITLE_MAX, type PageDraft } from './draft';
import { SEO_CANONICAL_MAX, SEO_DESCRIPTION_ADVICE, SEO_DESCRIPTION_MAX, SEO_TITLE_ADVICE, SEO_TITLE_MAX, countOf, type SeoProblems } from './pageFormModel';

export interface PageFormProps {
  siteId: string;
  draft: PageDraft;
  /** The home page has no address of its own. */
  home: boolean;
  /** Draft page that never was published: an empty slug is made from the title. */
  neverPublished: boolean;
  /** The page is (or was) live: renaming its slug redirects visitors. */
  live: boolean;
  /** The slug as saved. */
  savedSlug: string;
  /** `required` | `too_long` | null */
  titleError: string | null;
  /** `required` | `invalid_slug` | null */
  slugError: string | null;
  /** What the server refused, by field (`title`, `slug`). */
  serverErrors: Record<string, string>;
  seo: SeoProblems;
  onChange: (patch: Partial<Pick<PageDraft, 'title' | 'slug' | 'layout' | 'seo' | 'inSitemap'>>, key?: string) => void;
  disabled?: boolean;
}

function Field({ id, label, hint, error, counter, children }: { id: string; label: string; hint?: ReactNode; error?: string | null; counter?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1 text-xs">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="block text-muted">{label}</label>
        {counter && <span className="text-subtle tabular-nums">{counter}</span>}
      </div>
      {children}
      {error ? <p id={`${id}-error`} role="alert" className="break-words text-error">{error}</p> : hint ? <p id={`${id}-hint`} className="text-subtle">{hint}</p> : null}
    </div>
  );
}

/** The page's own settings: title, address, layout and SEO. Shown instead of a block's form while no block is selected. */
export default function PageForm({ siteId, draft, home, neverPublished, live, savedSlug, titleError, slugError, serverErrors, seo, onChange, disabled }: PageFormProps) {
  const { t } = useI18n();
  const base = useId();
  const id = (name: string) => `${base}-${name}`;
  const described = (name: string, error: boolean, hint: boolean) => (error ? `${id(name)}-error` : hint ? `${id(name)}-hint` : undefined);
  const titleText = titleError === 'required' ? t('site.pageform.error.titleRequired') : titleError === 'too_long' ? t('site.pageform.error.titleLong', { max: TITLE_MAX }) : serverErrors.title ?? null;
  const slugText = slugError === 'required' ? t('site.pageform.error.slugRequired') : slugError === 'invalid_slug' ? t('site.pageform.error.slugInvalid', { max: SLUG_MAX }) : serverErrors.slug ?? null;
  const renamed = live && !home && draft.slug !== savedSlug;
  const slugHint = renamed ? t('site.pageform.slugRedirect') : draft.slug === '' && neverPublished ? t('site.pageform.slugFromTitle') : t('site.pageform.slugHint');
  const setSeo = (patch: Partial<PageDraft['seo']>, key: string) => onChange({ seo: { ...draft.seo, ...patch } }, `seo:${key}`);

  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-sm font-medium text-heading">{t('site.pageform.title')}</h2>
        <p className="text-xs text-subtle">{t('site.pageform.subtitle')}</p>
      </header>

      <Field id={id('title')} label={`${t('site.pageform.name')} *`} error={titleText} counter={t('site.form.counter', { count: countOf(draft.title), max: TITLE_MAX })}>
        <input id={id('title')} className={INPUT} value={draft.title} disabled={disabled} aria-required="true" aria-invalid={!!titleText || undefined} aria-describedby={described('title', !!titleText, false)} onChange={e => onChange({ title: e.target.value }, 'page:title')} />
      </Field>

      <Field id={id('slug')} label={t('site.pageform.slug')} error={slugText} hint={home ? undefined : slugHint}>
        {home ? (
          <p id={id('slug')} className="rounded-lg border border-border bg-control px-3 py-1.5 text-sm text-muted">{t('site.pageform.homeSlug')}</p>
        ) : (
          <input
            id={id('slug')}
            className={`${INPUT} font-mono`}
            value={draft.slug}
            disabled={disabled}
            spellCheck={false}
            autoCapitalize="none"
            placeholder={neverPublished ? t('site.pageform.slugPlaceholder') : undefined}
            aria-invalid={!!slugText || undefined}
            aria-describedby={described('slug', !!slugText, true)}
            onChange={e => onChange({ slug: e.target.value }, 'page:slug')}
          />
        )}
      </Field>

      <Field id={id('layout')} label={t('site.pageform.layout')} hint={t(`site.pageform.layout.${draft.layout}.hint`)}>
        <Select<PageLayout>
          id={id('layout')}
          size="md"
          width="full"
          value={draft.layout}
          disabled={disabled}
          aria-describedby={`${id('layout')}-hint`}
          options={PAGE_LAYOUTS.map(layout => ({ value: layout, label: t(`site.pageform.layout.${layout}`), description: t(`site.pageform.layout.${layout}.hint`) }))}
          onChange={layout => onChange({ layout }, 'page:layout')}
        />
      </Field>

      <fieldset className="space-y-3 border-t border-border pt-3">
        <legend className="mb-1 text-xs font-medium text-heading">{t('site.pageform.seo')}</legend>
        <p className="text-xs text-subtle">{t('site.pageform.seoHint')}</p>
        <Field id={id('seoTitle')} label={t('site.pageform.seoTitle')} error={seo.title ? t('site.pageform.error.max', { max: SEO_TITLE_MAX }) : null} hint={countOf(draft.seo.title) > SEO_TITLE_ADVICE ? t('site.pageform.seoAdvice', { max: SEO_TITLE_ADVICE }) : null} counter={t('site.form.counter', { count: countOf(draft.seo.title), max: SEO_TITLE_ADVICE })}>
          <input id={id('seoTitle')} className={INPUT} value={draft.seo.title} disabled={disabled} placeholder={draft.title} aria-invalid={seo.title || undefined} aria-describedby={described('seoTitle', seo.title, false)} onChange={e => setSeo({ title: e.target.value }, 'title')} />
        </Field>
        <Field id={id('seoDescription')} label={t('site.pageform.seoDescription')} error={seo.description ? t('site.pageform.error.max', { max: SEO_DESCRIPTION_MAX }) : null} hint={countOf(draft.seo.description) > SEO_DESCRIPTION_ADVICE ? t('site.pageform.seoAdvice', { max: SEO_DESCRIPTION_ADVICE }) : null} counter={t('site.form.counter', { count: countOf(draft.seo.description), max: SEO_DESCRIPTION_ADVICE })}>
          <textarea id={id('seoDescription')} className={`${TEXTAREA} font-sans`} rows={3} value={draft.seo.description} disabled={disabled} aria-invalid={seo.description || undefined} aria-describedby={described('seoDescription', seo.description, false)} onChange={e => setSeo({ description: e.target.value }, 'description')} />
        </Field>
        <div className="space-y-1 text-xs">
          <MediaPicker
            siteId={siteId}
            label={t('site.pageform.ogImage')}
            value={draft.seo.ogImageMediaId}
            disabled={disabled}
            onChange={mediaId => setSeo({ ogImageMediaId: mediaId }, 'og')}
          />
          <p className="text-subtle">{t('site.pageform.ogImageHint')}</p>
        </div>
        <Field id={id('canonical')} label={t('site.pageform.canonical')} error={seo.canonicalUrl ? (countOf(draft.seo.canonicalUrl.trim()) > SEO_CANONICAL_MAX ? t('site.pageform.error.max', { max: SEO_CANONICAL_MAX }) : t('site.pageform.error.canonical')) : null} hint={t('site.pageform.canonicalHint')}>
          <input id={id('canonical')} className={INPUT} type="url" inputMode="url" value={draft.seo.canonicalUrl} disabled={disabled} placeholder="https://" aria-invalid={seo.canonicalUrl || undefined} aria-describedby={described('canonical', seo.canonicalUrl, true)} onChange={e => setSeo({ canonicalUrl: e.target.value }, 'canonical')} />
        </Field>
        <Switch label={t('site.pageform.noindex')} description={t('site.pageform.noindexHint')} checked={draft.seo.noindex} disabled={disabled} onChange={noindex => setSeo({ noindex }, 'noindex')} />
        <Switch label={t('site.pageform.sitemap')} description={t('site.pageform.sitemapHint')} checked={draft.inSitemap} disabled={disabled} onChange={inSitemap => onChange({ inSitemap }, 'page:sitemap')} />
      </fieldset>
    </div>
  );
}
