import { useRef, useState } from 'react';
import {
  EmptyState, ErrorState, FormField, Pagination, SearchBox, SidePanel, SkeletonText, SubmitButton, copyText, custom, formatBytes, useApi, useAsync, useClampPage,
  useConfirm, useConsole, useForm, useQueryPaging,
} from '@qodalis/console-kit';
import { deleteMedia, errorBody, getMedia, getMediaUsage, isCode, updateMedia, type Media, type Usage } from './api';
import { useI18n } from './i18n';
import { useErrorText } from './errors';
import { MAX_ALT, altProblem, dimensions, isImageType, isPdfType, isUsed, typeNames } from './mediaView';
import UploadDialog, { FileIcon } from './mediaUpload';
import { useFileDrop } from './useFileDrop';
import { MediaThumb } from './pickers/MediaPicker';
import { invalidateSiteData } from './pickers/data';
import type { TabProps } from './SitePanel';
import UsageList from './UsageList';
import { BUTTON, INPUT, PRIMARY_BUTTON } from './ui';
import { ListToolbar, RelTime, Screen } from './layout';

const GRID_SIZES = [24, 48, 96] as const;

/** The Media tab (`?tab=media`, `?q=`): the site's uploads as a paged grid with search, upload (drop or choose, alt text asked first) and a detail panel. */
export default function MediaTab({ site, info, can, params, go }: TabProps) {
  const { t } = useI18n();
  const api = useApi();
  const paging = useQueryPaging({ sizes: GRID_SIZES });
  const q = params.get('q') ?? '';
  const list = useAsync(() => getMedia(api, site.id, { q, page: paging.page + 1, size: paging.pageSize }), [api, site.id, q, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [pending, setPending] = useState<File[] | null>(null);
  const [open, setOpen] = useState<Media | null>(null);
  const chooser = useRef<HTMLInputElement>(null);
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
            <button type="button" className={PRIMARY_BUTTON} onClick={() => chooser.current?.click()}>{t('site.media.choose')}</button>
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
          detail={q ? undefined : can.edit ? t('site.media.emptyHint') : undefined}
          action={can.edit && !q ? <button type="button" className={BUTTON} onClick={() => chooser.current?.click()}>{t('site.media.choose')}</button> : undefined}
        />
      ) : (
        <ul aria-label={t('site.media.files')} className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
          {list.data.items.map(m => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => setOpen(m)}
                aria-label={t('site.media.open', { name: m.fileName })}
                className="w-full rounded-xl border border-border bg-surface p-2 text-left transition-colors hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <MediaThumb media={m} className="h-28 w-full" />
                <span className="mt-1.5 block truncate text-sm text-heading" title={m.fileName}>{m.fileName}</span>
                <span className="block truncate text-xs text-muted">{[formatBytes(m.size), dimensions(m), isPdfType(m.contentType) ? 'PDF' : ''].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.data && <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />}
      {pending && <UploadDialog siteId={site.id} info={info} files={pending} onClose={() => { setPending(null); changed(); }} onUploaded={() => invalidateSiteData(site.id, 'media')} />}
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
  const image = isImageType(media.contentType);
  const form = useForm<{ alt: string }>({
    initial: { alt: media.alt },
    rules: { alt: custom<string>(alt => (altProblem(alt, media.contentType) ? t('site.media.altInvalid', { max: MAX_ALT }) : null)) },
  });

  const copy = async () => {
    const ok = await copyText(absolute(media.url, apiBase));
    notify(ok ? t('site.media.copied') : t('site.media.copyFailed'), ok ? 'success' : 'error');
  };

  const saveAlt = async (v: { alt: string }) => {
    const updated = await updateMedia(api, media.id, { alt: v.alt.trim() });
    notify(t('site.media.altSaved'), 'success');
    onChanged(updated);
  };

  const remove = () =>
    void confirm({
      title: t('site.media.deleteTitle', { name: media.fileName }),
      message: t('site.media.deleteMessage'),
      confirmLabel: t('site.media.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteMedia(api, media.id);
          notify(t('site.media.deleted', { name: media.fileName }), 'success');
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
    <SidePanel open onClose={onClose} width="lg" title={media.fileName} actions={canEdit ? <button type="button" className={BUTTON} onClick={remove}>{t('site.media.delete')}</button> : undefined}>
      <div className="space-y-4">
        <div className="flex justify-center rounded-xl border border-border bg-control p-2">
          {image ? <img src={media.url} alt={media.alt} className="max-h-72 max-w-full rounded object-contain" /> : (
            <a href={media.url} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-2 p-6 text-sm text-accent hover:underline">
              <FileIcon className="h-16 w-16" />
              {t('site.media.openPdf')}
            </a>
          )}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          <dt className="text-muted">{t('site.media.type')}</dt><dd>{typeNames([media.contentType])}</dd>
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
        {(image || media.alt !== '') && (
          <form id={form.formId} onSubmit={form.handleSubmit(saveAlt)} noValidate className="space-y-2">
            <FormField form={form} name="alt" label={t('site.media.alt')} required={image} hint={t('site.media.altHint')}>
              {p => <input {...p} className={INPUT} disabled={!canEdit} autoComplete="off" />}
            </FormField>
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
