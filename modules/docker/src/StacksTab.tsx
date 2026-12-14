import { useCallback, useMemo, useState, type ReactNode } from 'react';
import {
  Badge, DataTable, EmptyState, ErrorState, Pagination, SkeletonPage, SkeletonTable, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging,
  type ButtonGroupItem, type DropdownMenuItem,
} from '@qodalis/console-kit';
import {
  deleteStackCompose, getAllStacks, getCompose, getStack, getStacks, pullStack, stackAction, stackDown, stackUp,
  type ComposeInfo, type Operation, type Stack, type StackAction,
} from './api';
import ComposeEditor, { type EditorTarget } from './ComposeEditor';
import { useListSearch } from './listSearch';
import { useAction, useApi, useDocker, usePolling, type Go } from './DockerContext';
import { NONE, configHref, healthVariant, stackVariant, stateVariant } from './format';
import { useI18n, type MessageKey } from './i18n';
import { OperationsPanel, useOperations } from './operations';
import { stackRules, visibleStackFiles, type ActionRule } from './rules';
import StackLogs from './StackLogs';
import { BUTTON, CARD, INPUT, KeyValue, LINK, MobileMeta, PRIMARY_BUTTON, ACTIONS_COL, RowActions, Tabs, Toolbar, Trunc } from './ui';

/** Stacks (compose projects): the list, or one stack when `?stack=` names it. */
export default function StacksTab({ stack, go }: { stack: string | null; go: Go }) {
  return stack ? <StackDetail name={stack} go={go} /> : <StackList go={go} />;
}

/** Switch inside a confirm dialog; `onChange` keeps the value for when the dialog confirms (the dialog's text is static). */
function FlagSwitch({ onChange, label }: { onChange: (value: boolean) => void; label: string }) {
  return (
    <label className="mt-3 inline-flex items-center gap-2 text-sm text-text">
      <input type="checkbox" role="switch" defaultChecked={false} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** The compose CLI is missing or no roots are set: the server's text, and where to fix it. */
function ComposeBanner({ compose }: { compose: ComposeInfo | undefined }) {
  const { t } = useI18n();
  const { hasPermission } = useConsole();
  if (!compose || compose.available) return null;
  return (
    <div role="status" className={`${CARD} p-3 space-y-1`}>
      <div className="text-sm font-medium text-heading">{t('docker.composeUnavailable')}</div>
      <p className="text-sm text-muted break-words">{compose.error ?? t('docker.composeUnavailableHint')}</p>
      {hasPermission('config:read') && <a href={configHref()} className={`${LINK} text-sm inline-block`}>{t('docker.openSettings')} ↗</a>}
    </div>
  );
}

/**
 * The actions of a stack for the viewer: start/stop/restart/pull (`docker:manage`), and with `docker:admin` down (asks),
 * and, when the compose CLI is available (section 12 of the contract), New stack, Edit, Deploy (asks, "pull images"),
 * Down (asks, "remove volumes") and Delete file (a stack that is down, asks). Protected containers are reported by the
 * server (409 text) while the others still run: the failures are shown.
 */
function useStackActions(onDone: () => void, track: (op: Operation) => void, onRemoved?: () => void) {
  const { t } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const { busy, run } = useAction();
  const compose = useAsync(() => getCompose(api, host), [api, host]);
  const canCompose = can.admin && compose.data?.available === true;
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [taken, setTaken] = useState<string[]>([]);

  const act = useCallback(
    async (s: Pick<Stack, 'name'>, action: StackAction) => {
      let failures: string[] = [];
      const ok = await run(`${s.name}:${action}`, async () => {
        const res = await stackAction(api, s.name, action, host);
        failures = res.results.filter(r => !r.ok).map(r => `${r.container}: ${r.error ?? ''}`);
      });
      if (ok) {
        if (failures.length > 0) notify(`${t('docker.stackPartial', { name: s.name })} ${failures.join('; ')}`, 'error');
        else notify(t('docker.actionDone', { action: t(`docker.action.${action}`), name: s.name }), 'success');
      }
      onDone();
    },
    [api, host, run, notify, t, onDone],
  );

  const down = useCallback(
    (s: Stack) => {
      const withFile = canCompose && s.composeFile !== null;
      const choice = { volumes: false };
      void confirm({
        title: t('docker.stackDownTitle', { name: s.name }),
        message: withFile
          ? <><p>{t('docker.stackDownFileMessage')}</p><FlagSwitch onChange={v => { choice.volumes = v; }} label={t('docker.removeVolumes')} /></>
          : t('docker.stackDownMessage'),
        confirmLabel: t('docker.stackDown'),
        tone: 'danger',
        onConfirm: async () => {
          let errors: string[] = [];
          if (await run(`${s.name}:down`, async () => void (errors = (await stackDown(api, s.name, host, withFile ? { volumes: choice.volumes } : undefined)).errors))) {
            notify(errors.length ? `${t('docker.stackPartial', { name: s.name })} ${errors.join('; ')}` : t('docker.stackDownDone', { name: s.name }), errors.length ? 'error' : 'success');
            onDone();
          }
        },
      });
    },
    [canCompose, confirm, t, run, api, host, notify, onDone],
  );

  const deploy = useCallback(
    (s: Stack) => {
      const choice = { pull: false };
      void confirm({
        title: t('docker.deployTitle', { name: s.name }),
        message: <><p>{t('docker.deployMessage')}</p><FlagSwitch onChange={v => { choice.pull = v; }} label={t('docker.pullImages')} /></>,
        confirmLabel: t('docker.stackDeploy'),
        onConfirm: async () => {
          if (await run(`${s.name}:deploy`, async () => track((await stackUp(api, s.name, { pull: choice.pull }, host)).operation), t('docker.deployStarted', { name: s.name }))) onDone();
        },
      });
    },
    [confirm, t, run, track, api, host, onDone],
  );

  const deleteFile = useCallback(
    (s: Stack) =>
      void confirm({
        title: t('docker.deleteFileTitle', { name: s.name }),
        message: t('docker.deleteFileMessage'),
        confirmLabel: t('docker.stackDeleteFile'),
        tone: 'danger',
        onConfirm: async () => {
          if (await run(`${s.name}:delete`, () => deleteStackCompose(api, s.name, host), t('docker.fileDeleted', { name: s.name }))) {
            onDone();
            onRemoved?.();
          }
        },
      }),
    [confirm, t, run, api, host, onDone, onRemoved],
  );

  const composeAvailable = compose.data?.available === true;

  /**
   * The actions of a stack, by the state rules (`stackRules`): shown when the viewer has the permission, disabled with
   * the reason as tooltip when the state does not allow them. The row shows Start, Stop and Restart (the stack page also
   * Edit and Deploy); the rest are in the "⋯" menu.
   */
  const actions = useCallback(
    (s: Stack, page = false): { items: ButtonGroupItem[]; overflow: DropdownMenuItem[] } => {
      const rules = stackRules(s, { manage: can.manage, admin: can.admin, composeAvailable });
      const why = (rule: ActionRule) => (rule.enabled || !rule.why ? undefined : t(rule.why.key as MessageKey, rule.why.params));
      const button = (key: string, label: string, rule: ActionRule, onClick: () => void, tone?: ButtonGroupItem['tone']): ButtonGroupItem[] =>
        rule.visible
          ? [{ key, label, tone, ariaLabel: `${label} ${s.name}`, disabled: !rule.enabled || busy !== null, title: why(rule), loading: busy === `${s.name}:${key}`, onClick: e => { e.stopPropagation(); onClick(); } }]
          : [];
      const entry = (key: string, label: string, rule: ActionRule, onSelect: () => void, tone?: DropdownMenuItem['tone']): DropdownMenuItem[] =>
        rule.visible ? [{ key, label, tone, disabled: !rule.enabled || busy !== null, title: why(rule), onSelect }] : [];
      const edit = () => { setTaken([]); setEditor({ kind: 'edit', name: s.name }); };
      const pull = () => void run(`${s.name}:pull`, async () => track((await pullStack(api, s.name, host)).operation), t('docker.pullStarted', { name: s.name }));
      const editButtons = page
        ? [...button('edit', t('docker.stackEdit'), rules.edit, edit), ...button('deploy', t('docker.stackDeploy'), rules.deploy, () => deploy(s), 'success')]
        : [];
      const editEntries = page
        ? []
        : [...entry('edit', t('docker.stackEdit'), rules.edit, edit), ...entry('deploy', t('docker.stackDeploy'), rules.deploy, () => deploy(s))];
      return {
        items: [
          ...button('start', t('docker.action.start'), rules.start, () => void act(s, 'start'), 'success'),
          ...button('stop', t('docker.action.stop'), rules.stop, () => void act(s, 'stop')),
          ...button('restart', t('docker.action.restart'), rules.restart, () => void act(s, 'restart')),
          ...editButtons,
        ],
        overflow: [
          ...entry('pull', t('docker.pull'), rules.pull, pull),
          ...editEntries,
          ...entry('down', t('docker.stackDown'), rules.down, () => down(s), 'danger'),
          ...entry('delete', t('docker.stackDeleteFile'), rules.deleteFile, () => deleteFile(s), 'danger'),
        ],
      };
    },
    [can.manage, can.admin, composeAvailable, busy, act, run, track, api, host, t, deploy, down, deleteFile],
  );

  const editorDialog = (
    <ComposeEditor
      target={editor}
      taken={taken}
      onClose={() => setEditor(null)}
      onSaved={(name, operation) => {
        setEditor(null);
        notify(t('docker.composeSaved', { name }), 'success');
        if (operation) track(operation);
        onDone();
      }}
      onDeployFailed={(name, message) => {
        setEditor(null);
        notify(`${t('docker.composeSaved', { name })} ${message}`, 'error');
        onDone();
      }}
    />
  );

  return {
    actions,
    compose: compose.data ?? undefined,
    canCompose,
    newStack: (names: string[]) => { setTaken(names); setEditor({ kind: 'new' }); },
    dialog: <>{dialog}{editorDialog}</> as ReactNode,
  };
}

function StackList({ go }: { go: Go }) {
  const { t } = useI18n();
  const api = useApi();
  const { host } = useDocker();
  const paging = useQueryPaging();
  const search = useListSearch('docker.stacks.query', paging);
  const list = useAsync(() => getStacks(api, host, { q: search.q, page: paging.page + 1, size: paging.pageSize }), [api, host, search.q, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  usePolling(list.refresh, 10_000);
  const { operations, track } = useOperations(['stack-pull', 'stack-up'], list.refresh);
  const { actions, dialog, compose, canCompose, newStack } = useStackActions(list.refresh, track);
  const { can } = useDocker();
  const stacks = useMemo(() => list.data?.items ?? [], [list.data]);

  if (list.loading && !list.data) return <SkeletonTable rows={4} columns={5} label={t('docker.loading')} />;
  if (!list.data) return <ErrorState title={t('docker.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <div className="space-y-3">
      <ComposeBanner compose={compose} />
      <Toolbar>
        {canCompose && (
          <button type="button" className={PRIMARY_BUTTON} onClick={() => void getAllStacks(api, host).catch(() => stacks).then(all => newStack(all.map(x => x.name)))}>{t('docker.newStack')}</button>
        )}
        <input type="search" aria-label={t('docker.lst.searchStacks')} placeholder={t('docker.lst.searchStacks')} value={search.text} onChange={e => search.setText(e.target.value)} className={`${INPUT} sm:max-w-xs`} autoComplete="off" spellCheck={false} />
      </Toolbar>
      <OperationsPanel operations={operations} />
      {list.error && <ErrorState compact title={t('docker.refreshFailed')} error={list.error} />}
      <DataTable
        data={stacks}
        keyExtractor={s => s.name}
        defaultSort={{ key: 'name', direction: 'asc' }}
        emptyMessage={
          <EmptyState
            message={search.q ? t('docker.lst.noMatch') : t('docker.noStacks')}
            detail={search.q ? undefined : compose && !compose.available ? (compose.error ?? t('docker.composeUnavailableHint')) : canCompose && can.admin ? t('docker.noStacksHint') : undefined}
          />
        }
        columns={[
          { key: 'name', header: t('docker.col.name'), sortValue: s => s.name, render: s => (<div><div className="flex items-center gap-2"><button type="button" onClick={() => go({ stack: s.name })} className={`${LINK} font-medium whitespace-nowrap`}>{s.name}</button>{s.editable === false && <span title={s.reason}><Badge variant="neutral">{t('docker.stackNotManaged')}</Badge></span>}</div><MobileMeta><Badge variant={stackVariant(s.state)} dot>{t(`docker.stackState.${s.state}`)}</Badge><span className="tabular-nums">{s.running} / {s.containers}</span></MobileMeta></div>) },
          { key: 'state', header: t('docker.col.state'), className: 'hidden sm:table-cell', sortValue: s => s.state, render: s => <Badge variant={stackVariant(s.state)} dot>{t(`docker.stackState.${s.state}`)}</Badge> },
          { key: 'containers', header: t('docker.col.containers'), className: 'hidden sm:table-cell', sortValue: s => s.containers, render: s => <span className="tabular-nums">{s.running} / {s.containers}</span> },
          { key: 'services', header: t('docker.col.services'), className: 'hidden md:table-cell', render: s => <Trunc text={s.services.join(', ') || NONE} className="text-xs text-muted" /> },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: s => {
              const { items, overflow } = actions(s);
              return <RowActions label={t('docker.actionsFor', { name: s.name })} items={items} overflow={overflow} />;
            },
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {dialog}
    </div>
  );
}

function StackDetail({ name, go }: { name: string; go: Go }) {
  const { t } = useI18n();
  const api = useApi();
  const { host } = useDocker();
  const { hasPermission } = useConsole();
  const data = useAsync(() => getStack(api, name, host), [api, name, host]);
  usePolling(data.refresh, 10_000);
  const { operations, track } = useOperations(['stack-pull', 'stack-up'], data.refresh);
  const { actions, dialog, compose } = useStackActions(data.refresh, track, () => go({ stack: undefined }));
  const [view, setView] = useState('containers');

  const back = <button type="button" onClick={() => go({ stack: undefined })} className={BUTTON}>← {t('docker.back')}</button>;
  if (data.loading && !data.data) return <SkeletonPage label={t('docker.loading')} />;
  if (!data.data) return <div className="space-y-3">{back}<ErrorState title={t('docker.loadFailed')} error={data.error} onRetry={data.refetch} /></div>;
  const { stack, containers, composeFile } = data.data;
  const { items, overflow } = actions(stack, true);
  const files = visibleStackFiles({ configFiles: stack.configFiles, composeFile: composeFile?.path ?? stack.composeFile });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {back}
        <h3 className="text-base font-semibold text-heading break-all">{stack.name}</h3>
        <Badge variant={stackVariant(stack.state)} dot>{t(`docker.stackState.${stack.state}`)}</Badge>
        {(items.length > 0 || overflow.length > 0) && <div className="ml-auto"><RowActions label={t('docker.actionsFor', { name: stack.name })} items={items} overflow={overflow} /></div>}
      </div>
      <ComposeBanner compose={compose} />
      {stack.editable === false && stack.reason && <div role="status" className={`${CARD} p-3 text-sm text-muted break-words`}>{stack.reason}</div>}
      <OperationsPanel operations={operations} />
      <div className={`${CARD} p-4`}>
        <KeyValue
          items={[
            [t('docker.col.containers'), `${stack.running} / ${stack.containers}`],
            [t('docker.col.services'), stack.services.join(', ') || NONE],
            [t('docker.field.workingDir'), stack.workingDir ? <span key="wd" className="font-mono text-xs">{stack.workingDir}</span> : NONE],
            [t('docker.field.configFiles'), files.length ? <span key="cf" className="font-mono text-xs">{files.join(', ')}</span> : NONE],
          ]}
        />
      </div>
      <div className="-mx-4 sm:-mx-6">
        <Tabs label={t('docker.stacks.tabsLabel')} active={view} onChange={setView} tabs={[
          { id: 'containers', label: t('docker.col.containers') },
          { id: 'file', label: t('docker.composeFile') },
          { id: 'logs', label: t('docker.view.logs') },
        ]} />
      </div>
      {view === 'containers' && (
        <div role="tabpanel" aria-labelledby="tab-containers">
      <DataTable
        data={containers}
        keyExtractor={c => c.id}
        emptyMessage={<EmptyState message={t('docker.noContainers')} />}
        columns={[
          { key: 'name', header: t('docker.col.name'), render: c => (<div><button type="button" onClick={() => go({ tab: 'containers', container: c.id, stack: undefined })} className={`${LINK} font-medium whitespace-nowrap`}>{c.name}</button><MobileMeta><Trunc text={c.image} className="text-xs" max="max-w-[12rem]" /></MobileMeta></div>) },
          { key: 'service', header: t('docker.col.service'), className: 'hidden sm:table-cell', render: c => c.service ?? NONE },
          { key: 'image', header: t('docker.col.image'), className: 'hidden sm:table-cell', render: c => <Trunc text={c.image} className="text-xs" /> },
          { key: 'state', header: t('docker.col.state'), render: c => <Badge variant={stateVariant(c.state)} dot>{t(`docker.state.${c.state}`)}</Badge> },
          { key: 'health', header: t('docker.col.health'), className: 'hidden sm:table-cell', render: c => (c.health ? <Badge variant={healthVariant(c.health)}>{t(`docker.health.${c.health}`)}</Badge> : NONE) },
          { key: 'status', header: t('docker.col.status'), className: 'hidden md:table-cell', render: c => <span className="text-xs text-muted whitespace-nowrap">{c.status}</span> },
        ]}
      />
        </div>
      )}
      {view === 'file' && (
      <section className="space-y-2" role="tabpanel" aria-labelledby="tab-file">
        {composeFile ? (
          <div className={`${CARD} overflow-hidden`}>
            <div className="px-3 py-2 border-b border-border/75 text-xs font-mono text-subtle break-all">{composeFile.path}</div>
            <pre aria-label={t('docker.composeFile')} tabIndex={0} className="m-0 p-3 max-h-[28rem] overflow-auto font-mono text-xs leading-5 text-text whitespace-pre">{composeFile.content}</pre>
          </div>
        ) : (
          <p className="text-sm text-subtle">{t('docker.noComposeFile')}{hasPermission('config:read') && <> <a href={configHref()} className={LINK}>{t('docker.openSettings')} ↗</a></>}</p>
        )}
      </section>
      )}
      {view === 'logs' && (
        <div role="tabpanel" aria-labelledby="tab-logs"><StackLogs name={stack.name} /></div>
      )}
      {dialog}
    </div>
  );
}
