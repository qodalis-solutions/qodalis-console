import { useState } from 'react';
import { EmptyState, ErrorState, FormDialog, FormField, Pagination, SkeletonTable, custom, useApi, useAsync, useClampPage, useConfirm, useConsole, useForm, useQueryPaging } from '@qodalis/console-kit';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { ListTable, ListToolbar, NameCell, Screen } from './layout';
import type { TabProps } from './SitePanel';
import { errorBody } from './api';
import PublishDialog from './PublishDialog';
import { deleteText, getTexts, setText, usedByNames, type SiteText } from './textsApi';
import { MAX_TEXTS, MAX_TEXT_LENGTH, MAX_TEXT_NAME, nameProblem, valueProblem } from './textsView';
import { ACTIONS_COL, BUTTON, INPUT, PRIMARY_BUTTON, RowActions, TEXTAREA, Trunc } from './ui';

/**
 * Content → Texts: the site's named texts (an opening hours line, a phone number, a banner sentence). Any text field of a block can show one ("Use a site text"), so a sentence is
 * written once and changed here for every page. Needs `site:read`; add, change and remove need `site:edit`. Paged, the pager in the address.
 */
export default function TextsTab({ site, info, can, status, reloadSite }: TabProps) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const errorText = useErrorText();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging();
  const list = useAsync(() => getTexts(api, site.id, { page: paging.page + 1, size: paging.pageSize }), [api, site.id, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [target, setTarget] = useState<{ text: SiteText | null } | null>(null);
  /** The name of the text just saved that visitors will only see after a publish, with the publish dialog it offers. */
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);

  const removeNow = async (text: SiteText, force: boolean) => {
    await deleteText(api, site.id, text.name, force);
    notify(t('site.texts.removed', { name: text.name }), 'success');
    void list.refresh(); reloadSite();
  };
  // A text a page or a shared block still shows is not removed by a plain click: the confirmation lists where, and "Remove anyway" keeps the words on those pages
  const removeUsed = (text: SiteText, usedBy: SiteText['usedBy']) =>
    void confirm({
      title: t('site.texts.usedTitle', { name: text.name }),
      message: t('site.texts.usedMessage', { places: usedByNames({ usedBy }).join(', ') }),
      confirmLabel: t('site.texts.removeAnyway'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await removeNow(text, true);
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });
  const remove = (text: SiteText) => {
    if ((text.usedBy ?? []).length > 0) return removeUsed(text, text.usedBy);
    void confirm({
      title: t('site.texts.removeTitle', { name: text.name }),
      message: t('site.texts.removeMessage'),
      confirmLabel: t('site.texts.remove'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await removeNow(text, false);
        } catch (err) {
          // it became used since the list was read
          const body = errorBody(err);
          if (body?.code === 'text_in_use' && body.status === 409) return void setTimeout(() => removeUsed(text, (body as { usedBy?: SiteText['usedBy'] }).usedBy), 0);
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });
  };

  if (list.loading && !list.data) return <SkeletonTable rows={4} columns={3} label={t('site.texts.loading')} />;
  if (!list.data) return <ErrorState title={t('site.texts.loadFailed')} error={list.error} onRetry={list.refetch} />;

  const total = list.data.total;
  const full = total >= MAX_TEXTS;
  const add = can.edit && (
    <button type="button" className={PRIMARY_BUTTON} disabled={full} title={full ? t('site.texts.limit', { max: MAX_TEXTS }) : undefined} onClick={() => setTarget({ text: null })}>{t('site.texts.add')}</button>
  );

  return (
    <Screen width="list">
      <ListToolbar hint={t('site.texts.hint')}>{add}</ListToolbar>
      <ListTable
        data={list.data.items}
        keyExtractor={x => x.name}
        emptyMessage={<EmptyState message={t('site.texts.empty')} detail={can.edit ? t('site.texts.emptyHint') : undefined} action={can.edit ? <button type="button" className={BUTTON} onClick={() => setTarget({ text: null })}>{t('site.texts.add')}</button> : undefined} />}
        columns={[
          {
            key: 'name',
            header: t('site.texts.name'),
            render: x => (
              <NameCell meta={<Trunc text={x.value} max="max-w-[16rem]" />}>
                {can.edit ? (
                  <button type="button" className="font-medium font-mono text-sm text-heading hover:underline text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded" onClick={() => setTarget({ text: x })}>{x.name}</button>
                ) : (
                  <span className="font-medium font-mono text-sm text-heading">{x.name}</span>
                )}
              </NameCell>
            ),
          },
          { key: 'usedBy', header: t('site.texts.usedBy'), className: 'hidden lg:table-cell', render: x => <span className="text-xs text-muted">{usedByNames(x).length > 0 ? <Trunc text={usedByNames(x).join(', ')} max="max-w-[14rem]" /> : t('site.texts.notUsed')}</span> },
          { key: 'value', header: t('site.texts.value'), className: 'hidden sm:table-cell', render: x => <Trunc text={x.value || '—'} className="text-sm text-muted" max="max-w-[22rem] xl:max-w-[36rem]" /> },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: x => (
              <RowActions
                label={t('site.texts.actionsFor', { name: x.name })}
                items={can.edit ? [{ key: 'edit', label: t('site.texts.edit'), ariaLabel: `${t('site.texts.edit')} ${x.name}`, onClick: () => setTarget({ text: x }) }] : []}
                overflow={can.edit ? [{ key: 'rm', label: t('site.texts.remove'), tone: 'danger' as const, onSelect: () => remove(x) }] : []}
              />
            ),
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {target && (
        <TextDialog
          key={target.text?.name ?? '\0new'}
          siteId={site.id}
          text={target.text}
          existing={list.data.items.map(x => x.name)}
          onClose={() => setTarget(null)}
          onSaved={saved => {
            setTarget(null);
            // Live after a publish (the server could not or need not rebuild): a line with Publish now stays until it is done; the others say it in a notice
            if (needsPublish(saved)) setAwaiting(saved.name); else { setAwaiting(null); notify(savedNotice(saved, t), 'success'); }
            void list.refresh(); reloadSite();
          }}
        />
      )}
      {awaiting && (
        <div role="status" data-testid="texts-publish-needed" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-control px-3 py-2 text-sm text-text">
          <span>{t('site.texts.savedPublishNeeded', { name: awaiting })}</span>
          {can.publish && status.pages && <button type="button" className={BUTTON} onClick={() => setPublishing(true)}>{t('site.texts.publishNow')}</button>}
        </div>
      )}
      {publishing && status.pages && (
        <PublishDialog
          site={site}
          info={info}
          pages={status.pages}
          version={status.version}
          onClose={() => setPublishing(false)}
          rebuildBecause={t('site.publish.textChanged', { name: awaiting ?? '' })}
          onDone={() => setAwaiting(null)}
          onPublished={() => { setPublishing(false); setAwaiting(null); reloadSite(); }}
        />
      )}
      {dialog}
    </Screen>
  );
}

/** Visitors see a saved text only after a publish: the server says `publish_needed`, or (a server that cannot build the site) `render_on_client`. */
export const needsPublish = (saved: { live?: boolean; reason?: string }): boolean => saved.live === false && (saved.reason === 'publish_needed' || saved.reason === 'render_on_client');

/** What a saved text says about the live site: live at once, live after the next publish, or (an older server) just saved. */
export function savedNotice(saved: { name: string; rebuilt: boolean; live?: boolean; reason?: string }, t: (key: never, params?: Record<string, string>) => string): string {
  const say = t as (key: string, params?: Record<string, string>) => string;
  if (needsPublish(saved)) return say('site.texts.savedPublishNeeded', { name: saved.name });
  if (saved.live === false && saved.reason === 'scheduled') return say('site.texts.savedScheduled', { name: saved.name });
  if (saved.live === false && saved.reason === 'rate_limited') return say('site.texts.savedRateLimited', { name: saved.name });
  if (saved.live === true || saved.rebuilt) return say('site.texts.savedLive', { name: saved.name });
  return say('site.texts.saved', { name: saved.name });
}

type TextValues = { name: string; value: string };

/** Add or change one text: the name (fixed once made: other places point at it) and the text itself. */
export function TextDialog({ siteId, text, existing, initialName = '', onClose, onSaved }: { siteId: string; text: SiteText | null; existing: readonly string[]; initialName?: string; onClose: () => void; onSaved: (saved: { name: string; value: string; rebuilt: boolean; live?: boolean; reason?: string }) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const form = useForm<TextValues>({
    initial: { name: text?.name ?? initialName, value: text?.value ?? '' },
    rules: {
      name: custom<string, TextValues>(v => (text ? null : nameProblem(v, existing) ? t('site.texts.invalid') : null)),
      value: custom<string, TextValues>(v => (valueProblem(v) ? t('site.texts.invalid') : null)),
    },
  });
  const v = form.values;
  const np = text ? null : nameProblem(v.name, existing);
  const vp = valueProblem(v.value);
  const showName = np && np !== 'required' ? true : np === 'required' && (form.touched.has('name') || form.submitted);
  const nameMessage = np === 'format' ? t('site.texts.nameFormat', { max: MAX_TEXT_NAME }) : np === 'duplicate' ? t('site.texts.nameDuplicate') : t('site.texts.nameRequired');
  return (
    <FormDialog
      title={text ? t('site.texts.editTitle', { name: text.name }) : t('site.texts.newTitle')}
      form={form}
      onClose={onClose}
      submitLabel={t('site.texts.save')}
      labels={{ name: t('site.texts.name'), value: t('site.texts.value') }}
      onSubmit={async values => {
        const name = text?.name ?? values.name;
        const saved = await setText(api, siteId, name, values.value);
        onSaved({ name, value: values.value, rebuilt: saved.rebuilt, live: saved.live, reason: saved.reason });
      }}
    >
      <div className="space-y-1 text-xs">
        <label htmlFor={form.fieldId('name')} className="block text-muted">{t('site.texts.name')} <span aria-hidden>*</span></label>
        <input {...form.field('name')} className={`${INPUT} font-mono`} readOnly={!!text} disabled={!!text} autoComplete="off" spellCheck={false} aria-invalid={!!showName} aria-describedby={`${form.fieldId('name')}-hint`}
          />
        {showName ? <p role="alert" className="text-error">{nameMessage}</p> : <p id={`${form.fieldId('name')}-hint`} className="text-subtle">{text ? t('site.texts.nameFixed') : t('site.texts.nameHint')}</p>}
      </div>
      <FormField form={form} name="value" label={t('site.texts.value')}>
        {p => <textarea {...p} rows={5} className={TEXTAREA.replace('font-mono', '')} aria-invalid={!!vp} />}
      </FormField>
      <p className="text-xs text-subtle">{t('site.texts.count', { count: [...v.value].length, max: MAX_TEXT_LENGTH })}</p>
      {vp && <p role="alert" className="text-xs text-error">{vp === 'long' ? t('site.texts.tooLong', { max: MAX_TEXT_LENGTH }) : t('site.texts.control')}</p>}
    </FormDialog>
  );
}
