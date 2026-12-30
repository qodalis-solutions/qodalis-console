import { useState } from 'react';
import { Modal, Pagination, useApi, useAsync } from '@qodalis/console-kit';
import { getAllMenus, type Site } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import SchemePicker from './SchemePicker';
import ThemePreviewPane from './ThemePreviewPane';
import { ThemeImage } from './themeImage';
import { applyTheme, getTheme, getThemes, type ThemeApplied, type ThemePreview } from './themesApi';
import { schemeDots } from './themesView';
import { BUTTON, INPUT, PRIMARY_BUTTON } from './ui';
import { Icon } from './icons';

const PAGE = 6;

type Choice = 'theme' | 'keep';

/**
 * "Change theme": the installed themes to pick from (the built-in look first), the theme's colour schemes, a live preview of the site's own home page with the candidate
 * (Desktop, Tablet, Phone), two choices (colours and fonts, header and footer: the theme's or keep mine) and Apply. Applying never publishes.
 */
export default function ChangeThemeDialog({ site, initialTheme = null, onClose, onApplied }: { site: Site; /** The theme to start on (default: the site's own). */ initialTheme?: string | null; onClose: () => void; onApplied: (result: ThemeApplied, name: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const errorText = useErrorText();
  const current = site.themeId ?? 'base';
  const [page, setPage] = useState(0);
  const list = useAsync(() => getThemes(api, { page: page + 1, size: PAGE }), [api, page]);
  const [picked, setPicked] = useState(initialTheme ?? current);
  const [scheme, setScheme] = useState<string | undefined>(picked === 'base' || picked !== current ? undefined : (site.themeScheme ?? undefined));
  const [tokens, setTokens] = useState<Choice>('theme');
  const [chrome, setChrome] = useState<Choice>('theme');
  const menus = useAsync(() => getAllMenus(api, site.id), [api, site.id]);
  const [suggested, setSuggested] = useState<ThemePreview['suggested']>(undefined);
  // The menus the theme's header and footer show: what the person chose, else what the server suggests, else the site's own
  const [headerPick, setHeaderPick] = useState<string | null | undefined>(undefined);
  const [footerPick, setFooterPick] = useState<string | null | undefined>(undefined);
  const headerMenu = headerPick !== undefined ? headerPick : (suggested?.headerMenuId ?? site.headerMenuId ?? null);
  const footerMenu = footerPick !== undefined ? footerPick : (suggested?.footerMenuId ?? site.footerMenuId ?? null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const detail = useAsync(() => (picked === 'base' ? Promise.resolve(null) : getTheme(api, picked)), [api, picked]);
  const name = picked === 'base' ? t('site.themes.change.base') : (detail.data?.name ?? list.data?.items.find(x => x.id === picked)?.name ?? picked);
  const dots = detail.data ? schemeDots(detail.data.manifest) : [];

  const pick = (id: string) => {
    if (id === picked) return;
    setPicked(id);
    setScheme(undefined);
    setProblem('');
  };

  const apply = async () => {
    setBusy(true);
    setProblem('');
    try {
      onApplied(await applyTheme(api, site.id, { themeId: picked, scheme, tokens, chrome, ...(chrome === 'theme' && (menus.data ?? []).length > 0 ? { headerMenuId: headerMenu, footerMenuId: footerMenu } : {}), revision: site.revision }), name);
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Modal open size="full" title={t('site.themes.change.title')} onClose={busy ? () => undefined : onClose}
      actions={
        <>
          <button type="button" className={BUTTON} onClick={onClose} disabled={busy}>{t('site.themes.upload.cancel')}</button>
          <button type="button" className={PRIMARY_BUTTON} onClick={() => void apply()} disabled={busy || (detail.loading && picked !== 'base')}>{busy ? t('site.themes.change.applying') : t('site.themes.change.apply')}</button>
        </>
      }
    >
      <div className="grid min-h-0 gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <section aria-label={t('site.themes.list')} className="min-w-0 space-y-3">
          <ul className="space-y-2">
            <ThemeChoice id="base" name={t('site.themes.change.base')} note={t('site.themes.change.baseNote')} cover={null} picked={picked} current={current} onPick={pick} />
            {list.loading && !list.data && [0, 1, 2].map(i => <li key={i} aria-hidden="true" className="h-16 animate-pulse rounded-lg bg-control/40" />)}
            {(list.data?.items ?? []).map(x => <ThemeChoice key={x.id} id={x.id} name={x.name} note={t('site.themes.version', { version: x.version })} cover={x.cover} picked={picked} current={current} onPick={pick} />)}
          </ul>
          {list.data && list.data.total > PAGE && <Pagination page={page} pageSize={PAGE} total={list.data.total} onPage={setPage} onPageSize={() => undefined} sizes={[PAGE]} />}
        </section>
        <div className="min-w-0 space-y-4">
          <SchemePicker dots={dots} value={scheme} onChange={setScheme} />
          <ThemePreviewPane source={{ kind: 'site', siteId: site.id, siteName: site.name, themeId: picked, themeName: name }} scheme={scheme} height={520} onLoaded={p => setSuggested(p.suggested)} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Options legend={t('site.themes.change.tokens')} value={tokens} onChange={setTokens} theme={t('site.themes.change.useTheme')} keep={t('site.themes.change.keepMine')} hint={t('site.themes.change.tokensHint')} name="tokens" />
            <Options legend={t('site.themes.change.chrome')} value={chrome} onChange={setChrome} theme={t('site.themes.change.useTheme')} keep={t('site.themes.change.keepMine')} hint={t('site.themes.change.chromeHint')} name="chrome" />
          </div>
          {chrome === 'theme' && (menus.data ?? []).length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <MenuSelect label={t('site.themes.change.headerMenu')} value={headerMenu} onChange={setHeaderPick} menus={menus.data ?? []} />
              <MenuSelect label={t('site.themes.change.footerMenu')} value={footerMenu} onChange={setFooterPick} menus={menus.data ?? []} />
            </div>
          )}
          <p className="text-xs text-muted">{t('site.themes.change.notPublished')}</p>
          {problem && <p role="alert" className="rounded-lg bg-error/10 px-3 py-2 text-sm text-error">{problem}</p>}
        </div>
      </div>
    </Modal>
  );
}

function ThemeChoice({ id, name, note, cover, picked, current, onPick }: { id: string; name: string; note: string; cover: string | null; picked: string; current: string; onPick: (id: string) => void }) {
  const { t } = useI18n();
  const on = picked === id;
  return (
    <li>
      <button type="button" aria-pressed={on} onClick={() => onPick(id)} className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${on ? 'border-primary bg-primary/10' : 'border-border hover:bg-control-hover'}`}>
        {id === 'base' ? <span className="flex h-12 w-16 shrink-0 items-center justify-center rounded bg-control text-subtle"><Icon name="theme" className="h-5 w-5" /></span> : <ThemeImage address={cover} className="h-12 w-16 shrink-0 rounded" />}
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-heading">{name}</span>
          <span className="block truncate text-xs text-muted">{id === current ? t('site.themes.change.inUse') : note}</span>
        </span>
      </button>
    </li>
  );
}

function Options({ legend, value, onChange, theme, keep, hint, name }: { legend: string; value: Choice; onChange: (v: Choice) => void; theme: string; keep: string; hint: string; name: string }) {
  return (
    <fieldset className="space-y-1.5 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium text-heading">{legend}</legend>
      <label className="flex items-center gap-2 text-sm"><input type="radio" name={name} checked={value === 'theme'} onChange={() => onChange('theme')} />{theme}</label>
      <label className="flex items-center gap-2 text-sm"><input type="radio" name={name} checked={value === 'keep'} onChange={() => onChange('keep')} />{keep}</label>
      <p className="text-xs text-muted">{hint}</p>
    </fieldset>
  );
}

function MenuSelect({ label, value, onChange, menus }: { label: string; value: string | null; onChange: (id: string | null) => void; menus: Array<{ id: string; name: string }> }) {
  const { t } = useI18n();
  return (
    <label className="block text-xs text-muted">
      <span className="mb-1 block">{label}</span>
      <select className={INPUT} value={value ?? ''} onChange={e => onChange(e.target.value || null)}>
        <option value="">{t('site.themes.change.noMenu')}</option>
        {menus.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </label>
  );
}
