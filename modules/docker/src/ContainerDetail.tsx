import { Badge, ButtonGroup, DataTable, EmptyState, ErrorState, SkeletonPage, useAsync } from '@qodalis/console-kit';
import type { ButtonGroupItem } from '@qodalis/console-kit';
import { getContainer, getContainerSpec, type ContainerDetail as Detail } from './api';
import { useContainerActions } from './ContainerActions';
import { useApi, useDocker, usePolling, type Go } from './DockerContext';
import ExecTerminal from './ExecTerminal';
import LogsView from './LogsView';
import RunCommand from './RunCommand';
import StatsView from './StatsView';
import { NONE, healthVariant, portText, stateVariant } from './format';
import { useI18n } from './i18n';
import { BUTTON, CARD, KeyValue, Tabs } from './ui';

/** One container: summary, logs, stats and (with `docker:exec`) a one-off command. */
export default function ContainerDetail({ id, view, go }: { id: string; view: string | null; go: Go }) {
  const { t } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const data = useAsync(() => getContainer(api, id, host), [api, id, host]);
  usePolling(data.refresh, 5000);
  const { controls, dialog } = useContainerActions(data.refresh);
  // Whether the container can be edited (and why not) is the server's answer; no answer: no Edit and no Duplicate
  const spec = useAsync(() => (can.admin ? getContainerSpec(api, id, host).catch(() => null) : Promise.resolve(null)), [api, id, host, can.admin]);

  const back = (
    <button type="button" onClick={() => go({ container: undefined, view: undefined })} className={BUTTON}>
      ← {t('docker.back')}
    </button>
  );

  if (data.loading && !data.data) return <SkeletonPage label={t('docker.loading')} />;
  if (!data.data) {
    return (
      <div className="space-y-3">
        {back}
        <ErrorState title={t('docker.loadFailed')} error={data.error} onRetry={data.refetch} />
      </div>
    );
  }
  const c = data.data.container;
  const { items, overflow } = controls(c);
  const specAnswer = spec.data;
  // A container of a stack the Console manages is edited through the stack
  const stackEdit = !!specAnswer && !specAnswer.editable && !!specAnswer.stack && specAnswer.stackEditable === true;
  if (specAnswer) {
    const reason = specAnswer.editable ? undefined : specAnswer.reason ?? t('docker.form.notEditable');
    const edit: ButtonGroupItem = stackEdit ? {
      key: 'edit-stack',
      label: t('docker.ctn.editStack'),
      ariaLabel: `${t('docker.ctn.editStack')} ${specAnswer.stack}`,
      onClick: () => go({ tab: 'stacks', stack: specAnswer.stack ?? undefined, container: undefined, form: undefined, view: undefined }),
    } : {
      key: 'edit',
      label: t('docker.form.edit'),
      ariaLabel: reason ? `${t('docker.form.edit')} ${c.name}: ${reason}` : `${t('docker.form.edit')} ${c.name}`,
      disabled: !specAnswer.editable,
      onClick: () => go({ form: 'edit' }),
    };
    const duplicate: ButtonGroupItem = { key: 'duplicate', label: t('docker.form.duplicate'), ariaLabel: `${t('docker.form.duplicate')} ${c.name}`, onClick: () => go({ form: 'duplicate' }) };
    items.push(edit, duplicate);
  }
  const notEditable = specAnswer && !specAnswer.editable && !stackEdit ? specAnswer.reason ?? t('docker.form.notEditable') : null;
  // Commands and the terminal need docker:exec; the server refuses them on a protected container
  const execViews = can.exec && !c.protected ? [{ id: 'run', label: t('docker.view.run') }, { id: 'terminal', label: t('docker.view.terminal') }] : [];
  const views = [
    { id: 'summary', label: t('docker.view.summary') },
    { id: 'logs', label: t('docker.view.logs') },
    { id: 'stats', label: t('docker.view.stats') },
    ...execViews,
  ];
  const active = views.some(v => v.id === view) ? (view as string) : 'summary';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {back}
        <h3 className="text-base font-semibold text-heading break-all">{c.name}</h3>
        <Badge variant={stateVariant(c.state)} dot>{t(`docker.state.${c.state}`)}</Badge>
        {c.health && <Badge variant={healthVariant(c.health)}>{t(`docker.health.${c.health}`)}</Badge>}
        {c.protected && <Badge variant="info">{t('docker.protected')}</Badge>}
        {(items.length > 0 || overflow.length > 0) && (
          <div className="ml-auto">
            <ButtonGroup label={t('docker.actionsFor', { name: c.name })} items={items} overflow={overflow} />
          </div>
        )}
      </div>
      {notEditable && <p role="status" className="text-xs text-muted">{t('docker.form.editDisabled', { reason: notEditable })}</p>}
      {data.error && <ErrorState compact title={t('docker.refreshFailed')} error={data.error} />}
      <div className={CARD}>
        <Tabs tabs={views} active={active} label={c.name} onChange={v => go({ view: v === 'summary' ? undefined : v })} />
        <div className="p-4" role="tabpanel" aria-labelledby={`tab-${active}`}>
          {active === 'summary' && <Summary c={c} />}
          {active === 'logs' && <LogsView id={c.id} />}
          {active === 'stats' && <StatsView id={c.id} running={c.state === 'running'} />}
          {active === 'run' && <RunCommand id={c.id} running={c.state === 'running'} />}
          {active === 'terminal' && (c.state === 'running' ? <ExecTerminal id={c.id} /> : <EmptyState message={t('docker.run.notRunning')} />)}
        </div>
      </div>
      {dialog}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h4 className="text-xs font-semibold text-subtle uppercase tracking-wide">{title}</h4>
      {children}
    </section>
  );
}

function Summary({ c }: { c: Detail }) {
  const { t, formatDate } = useI18n();
  const when = (value: string | null) => (value ? formatDate(value) : NONE);
  return (
    <div className="space-y-6">
      <Section title={t('docker.section.container')}>
        <KeyValue
          items={[
            [t('docker.field.id'), <span key="id" className="font-mono text-xs">{c.id}</span>],
            [t('docker.field.image'), c.image],
            [t('docker.field.status'), c.status],
            [t('docker.field.created'), when(c.createdAt)],
            [t('docker.field.started'), when(c.startedAt)],
            [t('docker.field.finished'), when(c.finishedAt)],
            [t('docker.field.exitCode'), c.exitCode === null ? NONE : String(c.exitCode)],
            [t('docker.field.restartPolicy'), `${c.restartPolicy || NONE} · ${t('docker.restarts', { count: c.restartCount })}`],
            [t('docker.field.platform'), c.platform || NONE],
            [t('docker.field.command'), <span key="cmd" className="font-mono text-xs">{c.command.join(' ') || NONE}</span>],
            ...(c.stack ? ([[t('docker.field.stack'), `${c.stack}${c.service ? ` / ${c.service}` : ''}`]] as Array<[string, string]>) : []),
          ]}
        />
      </Section>
      <Section title={t('docker.section.ports')}>
        {c.ports.length === 0 ? (
          <p className="text-sm text-subtle">{t('docker.none')}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {c.ports.map((p, i) => <li key={i} className="font-mono text-xs px-2 py-1 rounded-md bg-control border border-border">{portText(p)}</li>)}
          </ul>
        )}
      </Section>
      <Section title={t('docker.section.mounts')}>
        <DataTable
          plain
          data={c.mounts}
          keyExtractor={m => `${m.destination}`}
          emptyMessage={<EmptyState message={t('docker.none')} />}
          columns={[
            { key: 'type', header: t('docker.col.type'), render: m => m.type },
            { key: 'source', header: t('docker.col.source'), render: m => <span className="font-mono text-xs break-all">{m.source}</span> },
            { key: 'destination', header: t('docker.col.destination'), render: m => <span className="font-mono text-xs break-all">{m.destination}</span> },
            { key: 'rw', header: t('docker.col.mode'), render: m => (m.rw ? 'rw' : 'ro') },
          ]}
        />
      </Section>
      <Section title={t('docker.section.networks')}>
        <DataTable
          plain
          data={c.networks}
          keyExtractor={n => n.name}
          emptyMessage={<EmptyState message={t('docker.none')} />}
          columns={[
            { key: 'name', header: t('docker.col.name'), render: n => n.name },
            { key: 'ip', header: t('docker.col.ip'), render: n => <span className="font-mono text-xs">{n.ip || NONE}</span> },
            { key: 'gateway', header: t('docker.col.gateway'), render: n => <span className="font-mono text-xs">{n.gateway || NONE}</span> },
            { key: 'mac', header: t('docker.col.mac'), render: n => <span className="font-mono text-xs">{n.mac || NONE}</span> },
          ]}
        />
      </Section>
      <Section title={t('docker.section.environment')}>
        {c.env.length === 0 ? (
          <p className="text-sm text-subtle">{t('docker.none')}</p>
        ) : (
          <pre className="font-mono text-xs bg-control/50 border border-border rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all">{c.env.join('\n')}</pre>
        )}
      </Section>
    </div>
  );
}
