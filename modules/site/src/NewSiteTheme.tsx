import { useState } from 'react';
import { Pagination, useApi, useAsync } from '@qodalis/console-kit';
import { useI18n } from './i18n';
import { Icon } from './icons';
import SchemePicker from './SchemePicker';
import { ThemeImage } from './themeImage';
import { getTheme, getThemes } from './themesApi';
import { humanPageName, schemeDots } from './themesView';

const PAGE = 6;

/** The "Pick a theme" step of the new-site dialog: the built-in look and the installed themes as cards (a page of six at a time), then the theme's colour schemes. */
export function ThemeStep({ value, scheme, onChange }: { value: string; scheme: string; onChange: (themeId: string, scheme: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const [page, setPage] = useState(0);
  const list = useAsync(() => getThemes(api, { page: page + 1, size: PAGE }), [api, page]);
  const detail = useAsync(() => (value ? getTheme(api, value) : Promise.resolve(null)), [api, value]);
  const dots = detail.data ? schemeDots(detail.data.manifest) : [];
  const card = (id: string, name: string, note: string, cover: string | null) => {
    const on = value === id;
    return (
      <li key={id || 'none'}>
        <button type="button" aria-pressed={on} onClick={() => onChange(id, '')} className={`relative flex w-full flex-col overflow-hidden rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${on ? 'border-primary bg-primary/10' : 'border-border hover:bg-control-hover'}`}>
          {id ? <ThemeImage address={cover} className="aspect-[8/5] w-full" /> : <span className="flex aspect-[8/5] w-full items-center justify-center bg-control text-subtle"><Icon name="theme" className="h-7 w-7" /></span>}
          <span className="space-y-0.5 p-2.5">
            <span className="block truncate text-sm font-medium text-heading">{name}</span>
            <span className="block truncate text-xs text-muted">{note}</span>
          </span>
          {on && <span aria-hidden="true" className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-on-primary shadow"><Icon name="check" className="h-3 w-3" /></span>}
        </button>
      </li>
    );
  };
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-sm font-medium text-heading">{t('site.new.theme')}</legend>
      <ul className="grid gap-3 sm:grid-cols-3">
        {card('', t('site.new.theme.none'), t('site.new.theme.noneNote'), null)}
        {list.loading && !list.data && [0, 1].map(i => <li key={i} aria-hidden="true" className="aspect-[8/6] animate-pulse rounded-xl bg-control/40" />)}
        {(list.data?.items ?? []).map(x => card(x.id, x.name, t('site.themes.version', { version: x.version }), x.cover))}
      </ul>
      {list.data && list.data.total > PAGE && <Pagination page={page} pageSize={PAGE} total={list.data.total} onPage={setPage} onPageSize={() => undefined} sizes={[PAGE]} />}
      {value && <SchemePicker dots={dots} value={scheme || undefined} onChange={s => onChange(value, s ?? '')} />}
    </fieldset>
  );
}

/** The "Pick the pages" step: the theme's ready pages as checkboxes, all ticked at first. */
export function ThemePagesStep({ themeId, selected, onChange }: { themeId: string; selected: string[] | null; onChange: (pages: string[]) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const detail = useAsync(() => getTheme(api, themeId), [api, themeId]);
  const all = detail.data?.manifest.pages ?? [];
  const chosen = selected ?? all;
  if (detail.loading && !detail.data) return <div role="status" aria-label={t('site.themes.loading')} className="h-32 animate-pulse rounded-lg bg-control/40" />;
  if (!detail.data) return <p role="alert" className="text-sm text-error">{t('site.themes.details.loadFailed')}</p>;
  if (all.length === 0) return <p className="text-sm text-muted">{t('site.new.pages.none')}</p>;
  const toggle = (id: string) => onChange(chosen.includes(id) ? chosen.filter(x => x !== id) : all.filter(x => x === id || chosen.includes(x)));
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium text-heading">{t('site.new.pages')}</legend>
      <p className="text-xs text-muted">{t('site.new.pages.hint')}</p>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {all.map(id => (
          <li key={id}>
            <label className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-control-hover">
              <input type="checkbox" checked={chosen.includes(id)} onChange={() => toggle(id)} />
              {humanPageName(id)}
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
