import { useState } from 'react';
import { Badge, EmptyState, ErrorState, Pagination, Select, SidePanel, SkeletonTable, downloadBlob, useApi, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { API, SUBMISSION_STATUSES, deleteSubmission, enc, exportSubmissions, getSubmissions, setSubmissionStatus, updateSubmissionValues, type Form, type Submission, type SubmissionStatus } from './api';
import { cellText, slugName, submissionKeys } from './formsView';
import { useI18n } from './i18n';
import { useErrorText } from './errors';
import type { TabProps } from './SitePanel';
import { ACTIONS_COL, BUTTON, Check, INPUT, PRIMARY_BUTTON, RowActions, Trunc } from './ui';
import { ListTable, ListToolbar, NameCell, RelTime, Screen } from './layout';

const VARIANT = { new: 'info', read: 'neutral', spam: 'warning', approved: 'success', rejected: 'error', done: 'neutral' } as const;
/** The statuses "Mark as…" offers (Approve and Reject are their own actions). */
const MARKS = SUBMISSION_STATUSES.filter(s => s !== 'approved' && s !== 'rejected') as Array<Exclude<SubmissionStatus, 'approved' | 'rejected'>>;

/** The submissions of one form (`?tab=forms&form=<id>`, `site:forms`): a status filter, the fields as columns, a detail panel, mark and delete, CSV export. */
export default function SubmissionsView({ go, params, formId, can }: TabProps & { formId: string }) {
  const { t, formatDate } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { fetch, notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const status = (SUBMISSION_STATUSES as string[]).includes(params.get('status') ?? '') ? (params.get('status') as SubmissionStatus) : '';
  const paging = useQueryPaging();
  const definition = useAsync(() => api.get<Form>(`${API}/forms/${enc(formId)}`), [api, formId]);
  const list = useAsync(() => getSubmissions(api, formId, { status, page: paging.page + 1, size: paging.pageSize }), [api, formId, status, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [open, setOpen] = useState<Submission | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [flowValues, setFlowValues] = useState<Record<string, string>>({});
  const back = () => go({ form: undefined, status: undefined });

  const mark = async (s: Submission, next: SubmissionStatus) => {
    setBusy(true);
    try {
      const updated = await setSubmissionStatus(api, s.id, next);
      setOpen(prev => (prev?.id === s.id ? { ...s, ...updated } : prev));
      void list.refresh();
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const markMany = async (ids: string[], next: SubmissionStatus) => {
    setBusy(true);
    let failed = 0;
    for (const id of ids) {
      try {
        await setSubmissionStatus(api, id, next);
      } catch (err) {
        failed++;
        if (failed === 1) notify(errorText(err), 'error');
      }
    }
    setBusy(false);
    setPicked(new Set());
    if (failed < ids.length) notify(t('site.submissions.bulkDone', { count: ids.length - failed }), 'success');
    void list.refresh();
  };

  const openSubmission = (s: Submission | null) => {
    setOpen(s);
    setFlowValues({});
  };

  const saveValues = async (s: Submission) => {
    setBusy(true);
    try {
      const updated = await updateSubmissionValues(api, s.id, flowValues);
      setOpen({ ...s, ...updated });
      setFlowValues({});
      notify(t('site.submissions.valuesSaved'), 'success');
      void list.refresh();
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = (s: Submission) =>
    void confirm({
      title: t('site.submissions.deleteTitle'),
      message: t('site.submissions.deleteMessage'),
      confirmLabel: t('site.submissions.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteSubmission(api, s.id);
          notify(t('site.submissions.deleted'), 'success');
          setOpen(prev => (prev?.id === s.id ? null : prev));
          void list.refresh();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  const exportCsv = async () => {
    setBusy(true);
    try {
      downloadBlob(await exportSubmissions(fetch, formId), `${slugName(definition.data?.name ?? '') || 'form'}-submissions.csv`);
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  if ((definition.loading && !definition.data) || (list.loading && !list.data)) return <SkeletonTable rows={4} columns={5} label={t('site.submissions.loading')} />;
  if (!definition.data || !list.data) {
    return (
      <div className="space-y-3">
        <ErrorState title={t('site.submissions.loadFailed')} error={definition.error ?? list.error} onRetry={() => { definition.refetch(); list.refetch(); }} />
        <button type="button" className={BUTTON} onClick={back}>{t('site.submissions.back')}</button>
      </div>
    );
  }

  const form = definition.data;
  const keys = submissionKeys(form, list.data.items);
  const yes = t('site.submissions.yes');
  const no = t('site.submissions.no');
  const statusLabel = (s: SubmissionStatus) => t(`site.submissions.status.${s}`);
  const statusBadge = (s: Submission) => <Badge variant={VARIANT[s.status]}>{statusLabel(s.status)}</Badge>;
  const others = (s: Submission) => MARKS.filter(x => x !== s.status);
  const rejectable = (s: Submission) => s.status !== 'rejected';
  const flowFields = form.fields.filter(f => f.setByFlow);
  const pickedIds = list.data.items.filter(s => picked.has(s.id)).map(s => s.id);
  const allPicked = list.data.items.length > 0 && pickedIds.length === list.data.items.length;
  const toggle = (id: string, on: boolean) => setPicked(prev => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; });
  const markLabel = (x: (typeof MARKS)[number]) => t(`site.submissions.mark.${x}`);
  const publicFields = form.publicFields ?? [];
  const isPublic = publicFields.length > 0;
  /** Approve (only when the form has public fields) or Unapprove (an approved entry goes back to read). */
  const approval = (s: Submission) =>
    s.status === 'approved'
      ? { label: t('site.submissions.unapprove'), next: 'read' as const }
      : isPublic
        ? { label: t('site.submissions.approve'), next: 'approved' as const }
        : null;
  const publicLabels = publicFields.map(n => form.fields.find(f => f.name === n)?.label ?? n).join(', ');

  return (
    <Screen width="list">
      <ListToolbar hint={<span data-testid="public-note">{isPublic ? t('site.submissions.publicNote', { fields: publicLabels }) : t('site.submissions.noPublicFields')}</span>}>
        <button type="button" className={BUTTON} onClick={back}>{t('site.submissions.back')}</button>
        <h2 className="text-base font-semibold text-heading min-w-0 truncate">{t('site.submissions.title', { name: form.name })}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select<string>
            label={t('site.submissions.filter')}
            placeholder={t('site.submissions.filter')}
            value={status || null}
            onChange={v => go({ status: v })}
            onClear={() => go({ status: undefined })}
            options={SUBMISSION_STATUSES.map(s => ({ value: s, label: statusLabel(s) }))}
          />
          <button type="button" className={BUTTON} disabled={busy} onClick={() => void exportCsv()}>{t('site.submissions.export')}</button>
        </div>
      </ListToolbar>
      {list.data.items.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="bulk-bar">
          <Check label={t('site.submissions.selectAll')} checked={allPicked} onChange={on => setPicked(on ? new Set(list.data!.items.map(s => s.id)) : new Set())} />
          {pickedIds.length > 0 && (
            <>
              <span className="text-xs text-muted" role="status">{t('site.submissions.selected', { count: pickedIds.length })}</span>
              {isPublic && <button type="button" className={BUTTON} disabled={busy} onClick={() => void markMany(pickedIds, 'approved')}>{t('site.submissions.approve')}</button>}
              <button type="button" className={BUTTON} disabled={busy} onClick={() => void markMany(pickedIds, 'rejected')}>{t('site.submissions.reject')}</button>
              <Select<string>
                label={t('site.submissions.markAs')}
                placeholder={t('site.submissions.markAs')}
                value={null}
                disabled={busy}
                onChange={v => void markMany(pickedIds, v as SubmissionStatus)}
                options={MARKS.map(x => ({ value: x, label: statusLabel(x) }))}
              />
            </>
          )}
        </div>
      )}
      <ListTable
        data={list.data.items}
        keyExtractor={s => s.id}
        onRowClick={s => openSubmission(s)}
        highlight={s => s.status === 'new'}
        emptyMessage={<EmptyState message={status ? t('site.submissions.noMatch') : t('site.submissions.empty')} detail={status ? undefined : t('site.submissions.emptyHint')} />}
        columns={[
          {
            key: 'pick',
            header: '',
            className: 'w-8',
            render: s => <span onClick={e => e.stopPropagation()}><Check label={t('site.submissions.select', { date: formatDate(s.createdAt) })} checked={picked.has(s.id)} onChange={on => toggle(s.id, on)} /></span>,
          },
          {
            key: 'date',
            header: t('site.submissions.date'),
            render: s => (
              <NameCell meta={<>{statusBadge(s)}{keys[0] && <Trunc text={cellText(s.data[keys[0].name], yes, no)} max="max-w-[10rem]" />}</>}>
                <button type="button" onClick={e => { e.stopPropagation(); openSubmission(s); }} className={`text-left whitespace-nowrap text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded ${s.status === 'new' ? 'font-semibold text-heading' : 'text-muted'}`} aria-label={t('site.submissions.open', { date: formatDate(s.createdAt) })}>
                  <RelTime iso={s.createdAt} className="" />
                </button>
              </NameCell>
            ),
          },
          ...keys.slice(0, 5).map((k, i) => ({
            key: `f:${k.name}`,
            header: k.label,
            className: i < 2 ? 'hidden sm:table-cell' : i < 4 ? 'hidden lg:table-cell' : 'hidden xl:table-cell',
            render: (s: Submission) => <Trunc text={cellText(s.data[k.name], yes, no)} className="text-xs" max="max-w-[12rem]" />,
          })),
          { key: 'path', header: t('site.submissions.page'), className: 'hidden md:table-cell', render: (s: Submission) => <span className="text-xs text-muted font-mono">{s.pagePath || '—'}</span> },
          { key: 'status', header: t('site.submissions.statusCol'), className: 'hidden sm:table-cell', render: (s: Submission) => statusBadge(s) },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: (s: Submission) => (
              <RowActions
                label={t('site.submissions.actionsFor', { date: formatDate(s.createdAt) })}
                items={[{ key: 'open', label: t('site.submissions.openShort'), onClick: () => openSubmission(s) }]}
                overflow={[
                  ...(approval(s) ? [{ key: 'approval', label: approval(s)!.label, disabled: busy, onSelect: () => void mark(s, approval(s)!.next) }] : []),
                  ...(rejectable(s) ? [{ key: 'reject', label: t('site.submissions.reject'), disabled: busy, onSelect: () => void mark(s, 'rejected') }] : []),
                  ...others(s).map(x => ({ key: `mark:${x}`, label: markLabel(x), disabled: busy, onSelect: () => void mark(s, x) })),
                  { key: 'rm', label: t('site.submissions.delete'), tone: 'danger' as const, onSelect: () => remove(s) },
                ]}
              />
            ),
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      <SidePanel
        open={open !== null}
        onClose={() => openSubmission(null)}
        width="lg"
        title={open ? t('site.submissions.detailTitle', { date: formatDate(open.createdAt) }) : ''}
        actions={
          open && (
            <>
              {approval(open) && <button type="button" className={BUTTON} disabled={busy} onClick={() => void mark(open, approval(open)!.next)}>{approval(open)!.label}</button>}
              {rejectable(open) && <button type="button" className={BUTTON} disabled={busy} onClick={() => void mark(open, 'rejected')}>{t('site.submissions.reject')}</button>}
              {others(open).map(x => <button key={x} type="button" className={BUTTON} disabled={busy} onClick={() => void mark(open, x)}>{markLabel(x)}</button>)}
              <button type="button" className={BUTTON} onClick={() => remove(open)}>{t('site.submissions.delete')}</button>
            </>
          )
        }
      >
        {open && (
          <dl className="space-y-3 text-sm" data-testid="submission-detail">
            {submissionKeys(form, [open]).filter(k => !flowFields.some(f => f.name === k.name)).map(k => (
              <div key={k.name}>
                <dt className="text-xs text-muted">{k.label}</dt>
                <dd className="whitespace-pre-wrap break-words text-text">{cellText(open.data[k.name], yes, no) || '—'}</dd>
              </div>
            ))}
            {flowFields.length > 0 && (
              <div className="space-y-2 rounded-xl border border-border p-3" data-testid="flow-values">
                <p className="text-xs font-medium text-heading">{t('site.submissions.flowValues')}</p>
                <p className="text-xs text-muted">{t('site.submissions.flowValuesHint')}</p>
                {flowFields.map(f => {
                  const id = `flow-${f.name}`;
                  return (
                    <div key={f.name} className="space-y-1">
                      <label htmlFor={id} className="block text-xs text-muted">{f.label || f.name}</label>
                      <input id={id} className={INPUT} disabled={!can.forms} value={flowValues[f.name] ?? cellText(open.data[f.name], yes, no)} onChange={e => setFlowValues(prev => ({ ...prev, [f.name]: e.target.value }))} autoComplete="off" />
                    </div>
                  );
                })}
                <button type="button" className={PRIMARY_BUTTON} disabled={busy || Object.keys(flowValues).length === 0} onClick={() => void saveValues(open)}>{t('site.submissions.saveValues')}</button>
              </div>
            )}
            {open.data._consent !== undefined && (
              <div>
                <dt className="text-xs text-muted">{t('site.submissions.consent')}</dt>
                <dd>{cellText(open.data._consent, yes, no)}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-muted">{t('site.submissions.page')}</dt>
              <dd className="font-mono text-xs">{open.pagePath || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('site.submissions.statusCol')}</dt>
              <dd>{statusBadge(open)}</dd>
            </div>
          </dl>
        )}
      </SidePanel>
      {dialog}
    </Screen>
  );
}
