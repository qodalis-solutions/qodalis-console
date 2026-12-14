import { Badge, DataTable, EmptyState, ErrorState, Pagination, SkeletonTable, SubmitButton, formatBytes, required, useAsync, useClampPage, useConfirm, useConsole, useForm, useFormErrorText, useQueryPaging } from '@qodalis/console-kit';
import { getImages, getRegistries, pruneImages, pullImage, removeImage, type Image } from './api';
import { useAction, useApi, useDocker, type Go } from './DockerContext';
import { imageRules } from './rules';
import { NONE } from './format';
import { useListSearch } from './listSearch';
import { useI18n, type MessageKey } from './i18n';
import { OperationsPanel, useOperations } from './operations';
import { BUTTON, INPUT, MobileMeta, PRIMARY_BUTTON, ACTIONS_COL, RowActions, Toolbar, Trunc } from './ui';

/** The registry an image reference is pulled from: the part before the first `/` when it looks like a host, else Docker Hub. */
export function registryOf(image: string): string {
  const first = image.includes('/') ? image.split('/')[0] : '';
  const host = first.includes('.') || first.includes(':') || first === 'localhost' ? first : 'docker.io';
  return normalizeServer(host);
}

export function normalizeServer(server: string): string {
  const s = server.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return s === 'index.docker.io' || s === 'registry-1.docker.io' || s === 'registry.hub.docker.com' ? 'docker.io' : s;
}

/** Images: the list, search, pull (with the operation's progress), run, remove and prune. */
export default function ImagesTab({ go }: { go?: Go }) {
  const { t, formatNumber, formatDate } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const { notify } = useConsole();
  const paging = useQueryPaging();
  const search = useListSearch('docker.images.query', paging);
  const list = useAsync(() => getImages(api, host, { q: search.q, page: paging.page + 1, size: paging.pageSize }), [api, host, search.q, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const { confirm, dialog } = useConfirm();
  const { busy, run } = useAction();
  const form = useForm({ initial: { image: '' }, rules: { image: required() } });
  const formText = useFormErrorText();
  const pullError = form.visibleError('image');
  const { operations, track } = useOperations(['pull'], list.refresh);
  const images = list.data?.items ?? [];

  /** Re-pulls a tag; says which registry login was used when the server has one for the image's registry. */
  const repull = async (name: string) => {
    await run(`pull:${name}`, async () => {
      const operation = (await pullImage(api, name, host)).operation;
      track(operation);
      const registries = can.admin ? await getRegistries(api).catch(() => null) : null;
      const server = registries?.registries.find(r => normalizeServer(r.server) === registryOf(name))?.server;
      notify(server ? t('docker.lst.pullingLogin', { image: name, server }) : t('docker.lst.pulling', { image: name }), 'info');
    });
  };

  const pull = async ({ image }: { image: string }) => {
    const name = image.trim();
    if (await run('pull', async () => track((await pullImage(api, name, host)).operation), undefined, form.applyServerError)) form.reset();
  };

  const remove = (img: Image, force: boolean) => {
    const name = img.tags[0] ?? img.shortId;
    void confirm({
      title: t(force ? 'docker.lst.forceRemoveTitle' : 'docker.removeImageTitle', { name }),
      message: force && img.containers > 0 ? t('docker.removeImageUsed', { count: img.containers }) : t(force ? 'docker.lst.forceRemoveMessage' : 'docker.removeImageMessage'),
      confirmLabel: t(force ? 'docker.lst.forceRemove' : 'docker.action.remove'),
      tone: 'danger',
      onConfirm: async () => {
        if (await run(`rm:${img.id}`, () => removeImage(api, img.id, host, force), t('docker.removed', { name }))) list.refresh();
      },
    });
  };

  const prune = (all: boolean) =>
    void confirm({
      title: t(all ? 'docker.pruneImagesAllTitle' : 'docker.pruneImagesTitle'),
      message: t(all ? 'docker.pruneImagesAllMessage' : 'docker.pruneImagesMessage'),
      confirmLabel: t('docker.prune'),
      tone: 'danger',
      onConfirm: async () => {
        let result: Awaited<ReturnType<typeof pruneImages>> | undefined;
        if (await run('prune', async () => void (result = await pruneImages(api, host, all)))) {
          notify(t('docker.pruned', { count: result?.removed.length ?? 0, size: formatBytes(result?.reclaimedBytes ?? 0, formatNumber) }), 'success');
          list.refresh();
        }
      },
    });

  if (list.loading && !list.data) return <SkeletonTable rows={5} columns={6} label={t('docker.loading')} />;
  if (!list.data) return <ErrorState title={t('docker.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <div className="space-y-3">
      <Toolbar>
        {can.manage && (
          <form id={form.formId} onSubmit={form.handleSubmit(pull)} noValidate className="flex flex-wrap flex-1 min-w-[16rem] gap-2">
            <input {...form.field('image')} aria-label={t('docker.pullImage')} placeholder={t('docker.pullPlaceholder')} className={`${INPUT} sm:max-w-sm`} autoComplete="off" spellCheck={false} />
            <SubmitButton form={form} labels={{ image: t('docker.pullImage') }} className={PRIMARY_BUTTON} disabled={busy !== null}>{t('docker.pull')}</SubmitButton>
            {pullError !== undefined && <p id={`${form.fieldId('image')}-error`} role="alert" className="basis-full text-xs text-error break-words">{formText(pullError)}</p>}
          </form>
        )}
        <input type="search" aria-label={t('docker.lst.searchImages')} placeholder={t('docker.lst.searchImages')} value={search.text} onChange={e => search.setText(e.target.value)} className={`${INPUT} sm:max-w-xs`} autoComplete="off" spellCheck={false} />
        {can.admin && (
          <div className="flex gap-2 ml-auto">
            <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => prune(false)}>{t('docker.pruneDangling')}</button>
            <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => prune(true)}>{t('docker.pruneUnused')}</button>
          </div>
        )}
      </Toolbar>
      <OperationsPanel operations={operations} />
      {list.error && <ErrorState compact title={t('docker.refreshFailed')} error={list.error} />}
      <DataTable
        data={images}
        keyExtractor={i => i.id}
        defaultSort={{ key: 'created', direction: 'desc' }}
        emptyMessage={<EmptyState message={t(search.q ? 'docker.lst.noMatch' : 'docker.noImages')} />}
        columns={[
          {
            key: 'tags',
            header: t('docker.col.image'),
            sortValue: i => i.tags[0] ?? null,
            render: i => (
              <div className="space-y-0.5">
                {i.tags.length === 0 ? <span className="text-subtle">{'<none>'}</span> : i.tags.map(tag => <Trunc key={tag} text={tag} className="text-sm" max="max-w-[16rem] xl:max-w-[28rem]" />)}
                {i.dangling && <Badge variant="warning">{t('docker.dangling')}</Badge>}
                <MobileMeta><span className="tabular-nums">{formatBytes(i.sizeBytes, formatNumber)}</span><span>{t('docker.col.usedBy')}: {i.containers}</span></MobileMeta>
              </div>
            ),
          },
          { key: 'id', header: t('docker.col.id'), className: 'hidden md:table-cell', render: i => <span className="font-mono text-xs">{i.shortId}</span> },
          { key: 'size', header: t('docker.col.size'), className: 'hidden sm:table-cell', sortValue: i => i.sizeBytes, render: i => <span className="tabular-nums text-xs whitespace-nowrap">{formatBytes(i.sizeBytes, formatNumber)}</span> },
          { key: 'created', header: t('docker.col.created'), className: 'hidden md:table-cell', sortValue: i => (i.createdAt ? Date.parse(i.createdAt) : null), render: i => <span className="text-xs text-muted whitespace-nowrap">{i.createdAt ? formatDate(i.createdAt) : NONE}</span> },
          { key: 'used', header: t('docker.col.usedBy'), className: 'hidden sm:table-cell', sortValue: i => i.containers, render: i => <span className="tabular-nums">{i.containers}</span> },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: i => {
              const name = i.tags[0] ?? i.shortId;
              const rules = imageRules(i);
              const tip = (rule: { why?: { key: string; params?: Record<string, string | number> } }) => (rule.why ? t(rule.why.key as MessageKey, rule.why.params) : undefined);
              const items = [
                ...(can.admin && go && i.tags[0] ? [{ key: 'run', label: t('docker.lst.run'), ariaLabel: `${t('docker.lst.run')} ${name}`, disabled: !rules.run.enabled || busy !== null, title: tip(rules.run), onClick: () => go({ tab: 'containers', form: 'new', image: i.tags[0] }) }] : []),
                ...(can.manage && i.tags[0] ? [{ key: 'pull', label: t('docker.pull'), ariaLabel: `${t('docker.pull')} ${name}`, disabled: !rules.pull.enabled || busy !== null, title: tip(rules.pull), onClick: () => void repull(i.tags[0]) }] : []),
                ...(can.admin ? [{ key: 'rm', label: t('docker.action.remove'), tone: 'danger' as const, ariaLabel: `${t('docker.action.remove')} ${name}`, disabled: !rules.remove.enabled || busy !== null, title: tip(rules.remove), onClick: () => remove(i, false) }] : []),
              ];
              const overflow = can.admin ? [{ key: 'force', label: t('docker.lst.forceRemove'), tone: 'danger' as const, disabled: busy !== null, onSelect: () => remove(i, true) }] : [];
              return <RowActions label={t('docker.actionsFor', { name })} items={items} overflow={overflow} />;
            },
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {dialog}
    </div>
  );
}
