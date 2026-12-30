import { useState, type ReactNode } from 'react';
import { Badge, ErrorState, Modal, SkeletonText, useApi, useAsync, useConsole } from '@qodalis/console-kit';
import { getSites } from './api';
import { useI18n } from './i18n';
import SchemePicker from './SchemePicker';
import ThemePreviewPane from './ThemePreviewPane';
import { ThemeImage } from './themeImage';
import { getTheme, type ThemeDetail, type ThemeItem } from './themesApi';
import { humanSize, schemeDots, scriptState, sourceKey } from './themesView';
import { abilities } from './siteView';
import { BUTTON, INPUT, LINK } from './ui';

const row = (label: string, value: ReactNode) => (
  <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm"><dt className="text-muted">{label}</dt><dd className="min-w-0 text-right text-text">{value}</dd></div>
);

/** A theme in detail: a live preview with one of the server's sites (scheme and device switchable), what it contains, its scripts, and who uses it. */
export default function ThemeDetails({ id, onClose, onDownload, onDelete }: { id: string; onClose: () => void; onDownload: (theme: ThemeItem) => void; onDelete: (theme: ThemeItem) => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { hasPermission, navigate } = useConsole();
  const can = abilities(hasPermission);
  const detail = useAsync(() => getTheme(api, id), [api, id]);
  const theme = detail.data;
  return (
    <Modal open size="xl" title={t('site.themes.details.title', { name: theme?.name ?? id })} onClose={onClose}
      actions={theme && can.themes ? (
        <>
          <button type="button" className={BUTTON} onClick={() => onDownload(theme)}>{t('site.themes.menu.download')}</button>
          <button type="button" className={BUTTON} onClick={() => { onDelete(theme); onClose(); }}>{t('site.themes.menu.delete')}</button>
        </>
      ) : undefined}
    >
      {detail.loading && !theme ? (
        <div role="status" aria-label={t('site.themes.loading')} className="space-y-3"><SkeletonText /><SkeletonText /></div>
      ) : !theme ? (
        <ErrorState title={t('site.themes.details.loadFailed')} error={detail.error} onRetry={detail.refetch} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Preview theme={theme} onUse={!can.design ? undefined : siteId => { onClose(); navigate(`/${encodeURIComponent(siteId)}?tab=theme&change=${encodeURIComponent(theme.id)}`); }} />
          <Info theme={theme} when={formatDate(theme.installedAt)} />
        </div>
      )}
    </Modal>
  );
}

function Preview({ theme, onUse }: { theme: ThemeDetail; onUse?: (siteId: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const sites = useAsync(() => getSites(api, { page: 1, size: 100 }), [api]);
  const [siteId, setSiteId] = useState<string | null>(null);
  const [scheme, setScheme] = useState<string | undefined>(undefined);
  const list = sites.data?.items ?? [];
  const site = list.find(s => s.id === siteId) ?? list[0];
  const dots = schemeDots(theme.manifest);
  return (
    <section aria-label={t('site.themes.preview.title')} className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        {list.length > 1 && (
          <label className="min-w-0 text-xs text-muted">
            <span className="mb-1 block">{t('site.themes.preview.site')}</span>
            <select value={site?.id ?? ''} onChange={e => setSiteId(e.target.value)} className={`${INPUT} w-auto max-w-full`}>
              {list.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        <SchemePicker dots={dots} value={scheme} onChange={setScheme} />
        {site && onUse && <button type="button" className={`${BUTTON} ml-auto`} onClick={() => onUse(site.id)}>{t('site.themes.details.use', { site: site.name })}</button>}
      </div>
      {sites.loading && !sites.data ? (
        <div role="status" aria-label={t('site.themes.preview.loading')} className="h-72 animate-pulse rounded-lg bg-control/40" />
      ) : site ? (
        <ThemePreviewPane siteId={site.id} siteName={site.name} themeId={theme.id} themeName={theme.name} scheme={scheme} />
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-muted">{t('site.themes.preview.noSite')}</p>
          <ThemeImage address={theme.screenshots[0] ?? theme.cover} className="aspect-[8/5] w-full rounded-lg border border-border" />
        </div>
      )}
    </section>
  );
}

function Info({ theme, when }: { theme: ThemeDetail; when: string }) {
  const { t } = useI18n();
  const c = theme.contents;
  const none = t('site.themes.details.none');
  const script = scriptState(theme);
  const dots = schemeDots(theme.manifest);
  return (
    <div className="min-w-0 space-y-5">
      <section aria-label={t('site.themes.details.about')} className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">{t('site.themes.version', { version: theme.version })}</span>
          {theme.builtin && <Badge variant="info">{t('site.themes.builtin')}</Badge>}
          {theme.hasScripts && <Badge variant="neutral">{t('site.themes.script')}</Badge>}
        </div>
        <p className="text-sm text-text">{theme.description}</p>
        <dl className="divide-y divide-border">
          {row(t('site.themes.details.source'), t(sourceKey(theme.source)))}
          {theme.author && row(t('site.themes.details.author'), theme.author)}
          {theme.license && row(t('site.themes.details.license'), theme.license)}
          {theme.homepage && row(t('site.themes.details.homepage'), <a href={theme.homepage} target="_blank" rel="noopener noreferrer" className={LINK}>{theme.homepage}</a>)}
          {row(t('site.themes.details.size'), humanSize(theme.size))}
          {row(t('site.themes.details.installed'), when)}
        </dl>
      </section>
      <section aria-label={t('site.themes.details.contains')} className="space-y-1">
        <h3 className="text-sm font-semibold text-heading">{t('site.themes.details.contains')}</h3>
        <dl className="divide-y divide-border">
          {row(t('site.themes.details.pages'), c.pages || none)}
          {row(t('site.themes.details.sections'), c.sections || none)}
          {row(t('site.themes.details.parts'), c.parts || none)}
          {row(t('site.themes.details.blocks'), c.blocks || none)}
          {row(t('site.themes.details.schemes'), dots.length > 1 ? c.schemes.map(s => s.name).join(', ') : none)}
        </dl>
      </section>
      <section aria-label={t('site.themes.details.script')} className="space-y-1">
        <h3 className="text-sm font-semibold text-heading">{t('site.themes.details.script')}</h3>
        <p data-testid="script-state" data-state={script} className="text-sm text-muted">{t(script === 'none' ? 'site.themes.details.scriptNone' : script === 'run' ? 'site.themes.details.scriptRun' : 'site.themes.details.scriptOff')}</p>
      </section>
      <section aria-label={t('site.themes.details.sites')} className="space-y-1">
        <h3 className="text-sm font-semibold text-heading">{t('site.themes.details.sites')}</h3>
        {theme.sites.length === 0 ? <p className="text-sm text-muted">{t('site.themes.details.noSites')}</p> : <ul className="text-sm text-text">{theme.sites.map(s => <li key={s.id}>{s.name}</li>)}</ul>}
      </section>
    </div>
  );
}
