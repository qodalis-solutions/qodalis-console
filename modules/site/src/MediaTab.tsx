import { useRef, useState, type MouseEvent } from 'react';
import {
  Badge, EmptyState, ErrorState, FormField, Pagination, SearchBox, SidePanel, SkeletonText, SubmitButton, copyText, custom, formatBytes, useApi, useAsync, useClampPage,
  useConfirm, useConsole, useForm, useQueryPaging,
} from '@qodalis/console-kit';
import { deleteMedia, errorBody, getMedia, getMediaUsage, isCode, updateMedia, type Media, type Usage } from './api';
import { useI18n } from './i18n';
import { useErrorText } from './errors';
import { MAX_ALT, altProblem, dimensions, filesLink, isImageType, isPdfType, isUsed, typeNames } from './mediaView';
import { FilesPickDialog } from './mediaFiles';
import UploadDialog, { FileIcon } from './mediaUpload';
import { useFileDrop } from './useFileDrop';
import { MediaThumb } from './pickers/MediaPicker';
import { invalidateSiteData } from './pickers/data';
import type { TabProps } from './SitePanel';
import UsageList from './UsageList';
import { BUTTON, INPUT, PRIMARY_BUTTON } from './ui';
import { ListToolbar, RelTime, Screen } from './layout';

const GRID_SIZES = [24, 48, 96] as const;

/**
 * The Media tab (`?tab=media`, `?q=`): the files of Files linked to the site, as a paged grid with search, a status badge for a file that changed or is
 * gone, two ways to add (Upload into the site's media folder, drop or choose with alt text asked first; Choose from Files) and a detail panel.
 */
export default function MediaTab({ site, info, can, params, go }: TabProps) {
  const { t } = useI18n();
  const api = useApi();
  const paging = useQueryPaging({ sizes: GRID_SIZES });
  const q = params.get('q') ?? '';
  const list = useAsync(() => getMedia(api, site.id, { q, page: paging.page + 1, size: paging.pageSize }), [api, site.id, q, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [pending, setPending] = useState<File[] | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [open, setOpen] = useState<Media | null>(null);
  const chooser = useRef<HTMLInputElement>(null);
  const { notify } = useConsole();
  const { over, zone } = useFileDrop(files => can.edit && setPending(files));

  const changed = () => {
    invalidateSiteData(site.id, 'media');
    void list.refresh();
  };

  return (
    <div className="relative" {...(can.edit ? zone : {})}>
    <Screen width="list">
      <ListToolbar hint={can.edit ? t('site.media.limits', { types: typeNames(info.mediaTypes), max: formatBytes(info.maxUploadBytes) }) : undefined}>
        {can.edit && (
          <>
            <button type="button" className={PRIMARY_BUTTON} onClick={() => chooser.current?.click()}>{t('site.files.upload')}</button>
            <button type="button" className={BUTTON} onClick={() => setChoosing(true)}>{t('site.files.fromFiles')}</button>
            <input
              ref={chooser}
              type="file"
              multiple
              hidden
              tabIndex={-1}
              aria-label={t('site.media.chooseInput')}
              accept={info.mediaTypes.join(',')}
              onChange={e => {
                const chosen = Array.from(e.target.files ?? []);
                e.target.value = '';
                if (chosen.length > 0) setPending(chosen);
              }}
            />
          </>
        )}
        <SearchBox value={q} onApply={v => go({ q: v })} label={t('site.media.search')} />
      </ListToolbar>
      {can.edit && over && (
        <div aria-hidden className="absolute inset-0 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary/10 text-sm font-medium text-heading">{t('site.media.drop')}</div>
      )}
      {list.loading && !list.data ? (
        <SkeletonText lines={5} label={t('site.media.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('site.media.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : list.data.items.length === 0 ? (
        <EmptyState
          message={q ? t('site.media.noMatch') : t('site.media.empty')}
          detail={q ? undefined : can.edit ? t('site.files.emptyHint') : undefined}
          action={can.edit && !q ? <button type="button" className={BUTTON} onClick={() => setChoosing(true)}>{t('site.files.fromFiles')}</button> : undefined}
        />
      ) : (
        <ul aria-label={t('site.media.files')} className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
          {list.data.items.map(m => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => setOpen(m)}
                aria-label={t('site.media.open', { name: m.name })}
                className="w-full rounded-xl border border-border bg-surface p-2 text-left transition-colors hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <MediaThumb media={m} className="h-28 w-full" />
                <span className="mt-1.5 block truncate text-sm text-heading" title={m.name}>{m.name}</span>
                <span className="block truncate text-xs text-muted">{[formatBytes(m.size), dimensions(m), isPdfType(m.mime) ? 'PDF' : ''].filter(Boolean).join(' · ')}</span>
                {m.status !== 'ok' && <StatusBadge status={m.status} />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.data && <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />}
      {pending && <UploadDialog siteId={site.id} info={info} files={pending} onClose={() => { setPending(null); changed(); }} onUploaded={() => invalidateSiteData(site.id, 'media')} />}
      {choosing && (
        <FilesPickDialog
          siteId={site.id}
          kind="any"
          multiple
          title={t('site.files.fromFiles')}
          onClose={() => setChoosing(false)}
          onLinked={linked => {
            setChoosing(false);
            notify(t('site.files.linked', { count: linked.length }), 'success');
            changed();
          }}
        />
      )}
      {open && (
        <MediaDetail
          key={open.id}
          media={open}
          siteId={site.id}
          canEdit={can.edit}
          onClose={() => setOpen(null)}
          onChanged={updated => {
            if (updated) setOpen(updated);
            changed();
          }}
          onDeleted={() => {
            setOpen(null);
            changed();
          }}
        />
      )}
    </Screen>
    </div>
  );
}

/** `File changed` / `File missing`: a file replaced in Files is refreshed on the server; a missing one needs another file. */
function StatusBadge({ status }: { status: 'changed' | 'missing' | 'ok' }) {
  const { t } = useI18n();
  if (status === 'ok') return null;
  return <Badge variant={status === 'missing' ? 'error' : 'warning'} dot>{status === 'missing' ? t('site.files.status.missing') : t('site.files.status.changed')}</Badge>;
}

/** Opens the file in the Files page without reloading the Console (the link itself works in a new tab). */
/** Uploads from before media moved to Files sit under `/.unlinked/`: no file in Files stands behind them, so there is nothing to open there. */
export const isUnlinkedPath = (path: string) => path.startsWith('/.unlinked/');

const openInFiles = (path: string) => (e: MouseEvent<HTMLAnchorElement>) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  window.history.pushState(null, '', filesLink(window.location.pathname, path));
  window.dispatchEvent(new PopStateEvent('popstate'));
};

const absolute = (url: string, base: string) => {
  try {
    return new URL(url, base || window.location.origin).href;
  } catch {
    return url;
  }
};

function MediaDetail({ media, siteId, canEdit, onClose, onChanged, onDeleted }: {
  media: Media;
  siteId: string;
  canEdit: boolean;
  onClose: () => void;
  onChanged: (updated?: Media) => void;
  onDeleted: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify, apiBase } = useConsole();
  const { confirm, dialog } = useConfirm();
  const usage = useAsync(() => getMediaUsage(api, media.id), [api, media.id]);
  const [blocked, setBlocked] = useState<Usage | null>(null);
  const image = isImageType(media.mime);
  const form = useForm<{ alt: string; decorative: boolean }>({
    initial: { alt: media.alt, decorative: media.decorative === true },
    rules: { alt: custom<string, { alt: string; decorative: boolean }>((alt, values) => (altProblem(alt, media.mime, values.decorative) ? t('site.media.altInvalid', { max: MAX_ALT }) : null)) },
  });

  const copy = async () => {
    const ok = await copyText(absolute(media.url, apiBase));
    notify(ok ? t('site.media.copied') : t('site.media.copyFailed'), ok ? 'success' : 'error');
  };

  const saveAlt = async (v: { alt: string; decorative: boolean }) => {
    const updated = await updateMedia(api, media.id, v.decorative ? { alt: '', decorative: true } : { alt: v.alt.trim(), decorative: false });
    notify(t('site.media.altSaved'), 'success');
    onChanged(updated);
  };

  const remove = () =>
    void confirm({
      title: t('site.files.unlinkTitle', { name: media.name }),
      message: t('site.files.unlinkMessage'),
      confirmLabel: t('site.files.unlink'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteMedia(api, media.id);
          notify(t('site.files.unlinked', { name: media.name }), 'success');
          onDeleted();
        } catch (err) {
          const found = isCode(err, 'in_use', 409) ? errorBody(err)?.usage : undefined;
          if (found) {
            setBlocked(found);
            return;
          }
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  const shownUsage = blocked ?? usage.data;
  return (
    <SidePanel open onClose={onClose} width="lg" title={media.name} actions={canEdit ? <button type="button" className={BUTTON} onClick={remove}>{t('site.files.unlink')}</button> : undefined}>
      <div className="space-y-4">
        <div className="flex justify-center rounded-xl border border-border bg-control p-2">
          {image && media.status !== 'missing' ? <img src={media.url} alt={media.alt} className="max-h-72 max-w-full rounded object-contain" /> : (
            <a href={media.url} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-2 p-6 text-sm text-accent hover:underline">
              <FileIcon className="h-16 w-16" />
              {t('site.media.openPdf')}
            </a>
          )}
        </div>
        {media.status !== 'ok' && (
          <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <StatusBadge status={media.status} />
            {media.status === 'missing' ? t('site.files.missingHint') : t('site.files.changedHint')}
          </p>
        )}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          <dt className="text-muted">{t('site.files.path')}</dt>
          <dd className="break-all">
            {isUnlinkedPath(media.path) ? media.path : <a href={filesLink(window.location.pathname, media.path)} onClick={openInFiles(media.path)} className="text-accent hover:underline">{media.path}</a>}
          </dd>
          <dt className="text-muted">{t('site.media.type')}</dt><dd>{typeNames([media.mime])}</dd>
          <dt className="text-muted">{t('site.media.size')}</dt><dd>{formatBytes(media.size)}</dd>
          {dimensions(media) && (<><dt className="text-muted">{t('site.media.dimensions')}</dt><dd>{dimensions(media)}</dd></>)}
          <dt className="text-muted">{t('site.media.uploaded')}</dt><dd><RelTime iso={media.createdAt} className="" />{media.createdBy ? ` · ${media.createdBy}` : ''}</dd>
        </dl>
        <div className="space-y-1 text-xs">
          <span className="block text-muted">{t('site.media.url')}</span>
          <div className="flex gap-2">
            <input readOnly aria-label={t('site.media.url')} value={absolute(media.url, apiBase)} onFocus={e => e.currentTarget.select()} className={`${INPUT} font-mono`} />
            <button type="button" className={BUTTON} onClick={() => void copy()}>{t('site.media.copy')}</button>
          </div>
        </div>
        {!isUnlinkedPath(media.path) && <a href={filesLink(window.location.pathname, media.path)} onClick={openInFiles(media.path)} className={`${BUTTON} inline-flex`}>{t('site.files.open')}</a>}
        {(image || media.alt !== '') && (
          <form id={form.formId} onSubmit={form.handleSubmit(saveAlt)} noValidate className="space-y-2">
            <FormField form={form} name="alt" label={t('site.media.alt')} required={image && !form.values.decorative} hint={t('site.media.altHint')}>
              {p => <input {...p} className={INPUT} disabled={!canEdit || form.values.decorative} autoComplete="off" />}
            </FormField>
            {image && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={form.values.decorative} disabled={!canEdit} onChange={e => form.setValues({ alt: e.target.checked ? '' : form.values.alt, decorative: e.target.checked })} />
                <span>{t('site.media.decorative')}<span className="block text-xs text-muted">{t('site.media.decorativeHint')}</span></span>
              </label>
            )}
            {canEdit && <SubmitButton form={form} labels={{ alt: t('site.media.alt') }} requireDirty>{t('site.media.altSave')}</SubmitButton>}
            {form.submitError && <p role="alert" className="text-xs text-error break-words">{form.submitError}</p>}
          </form>
        )}
        <section aria-label={t('site.media.usedIn')} className="space-y-1">
          <h3 className="text-sm font-medium text-heading">{t('site.media.usedIn')}</h3>
          {blocked && <p role="alert" className="text-xs text-error">{t('site.media.inUse')}</p>}
          {!shownUsage ? (usage.error ? <p className="text-xs text-error">{t('site.media.usageFailed')}</p> : <SkeletonText lines={2} />) : isUsed(shownUsage) ? <UsageList usage={shownUsage} siteId={siteId} onNavigate={onClose} /> : <p className="text-xs text-muted">{t('site.media.unused')}</p>}
        </section>
      </div>
      {dialog}
    </SidePanel>
  );
}
