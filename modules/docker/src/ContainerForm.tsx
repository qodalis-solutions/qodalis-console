import { useEffect, useMemo, useState } from 'react';
import { ErrorState, SkeletonPage, SubmitButton, useAsync, useConfirm, useForm, type FormError } from '@qodalis/console-kit';
import {
  createContainer, getCompose, getContainerSpec, getImages, getNetworks, getVolumes, updateContainer,
  type ContainerSpec, type PullPolicy,
} from './api';
import {
  Cell, Issues, MONO, Rows, Section, SelectField, Switch, TextArea, TextField, useIssueText, type Patch,
} from './ContainerFormFields';
import {
  SPEC_FIELDS, emptyForm, formToSpec, specToForm, validateSpec, type ContainerForm as Form, type SpecIssue,
} from './containerSpec';
import { useApi, useDocker, type Go } from './DockerContext';
import { imageName } from './format';
import { useI18n } from './i18n';
import { OperationsPanel, useOperations } from './operations';
import { BUTTON, INPUT, PRIMARY_BUTTON } from './ui';

/** The form's values: the container fields plus the text of the JSON view (the other view of the same spec). */
type Values = { [K in keyof Form]: Form[K] } & { json: string };

/** The field an issue belongs to (its path's root; the healthcheck's fields are `hc*`), so the form knows which fields are invalid. */
const fieldOf = (path: string, view: 'form' | 'json'): keyof Values => {
  if (view === 'json') return 'json';
  const root = path.split('.')[0];
  if (root === 'healthcheck') return 'hcTest';
  return root in emptyForm() ? (root as keyof Values) : 'name';
};

export type FormMode = 'create' | 'edit' | 'duplicate';

/** `?form=` of the page: the container form is a view of the Containers tab. */
export const formModeOf = (value: string | null): FormMode | null => (value === 'new' ? 'create' : value === 'edit' || value === 'duplicate' ? value : null);

interface Loaded {
  original: ContainerSpec | undefined;
  form: Form;
  stack: string | null;
  /** The server's warning for an editable container of an unmanaged stack. */
  warning: string | null;
}

/** The container form: new (`create`), or filled from a container's `/spec` to edit it or to start a copy (`duplicate`). */
export default function ContainerForm({ mode, id, image = null, go }: { mode: FormMode; id: string | null; image?: string | null; go: Go }) {
  const { t } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const source = useAsync<Loaded | null>(async () => {
    if (mode === 'create' || !id) return { original: undefined, form: { ...emptyForm(), ...(mode === 'create' && image ? { image } : {}) }, stack: null, warning: null };
    const answer = await getContainerSpec(api, id, host);
    if (mode === 'edit' && !answer.editable) throw new Error(answer.reason ?? t('docker.form.notEditable'));
    return { original: answer.spec, form: specToForm(answer.spec, { duplicate: mode === 'duplicate' }), stack: answer.stack, warning: mode === 'edit' ? answer.warning ?? null : null };
  }, [api, host, mode, id, image]);
  // What the form suggests and checks against is optional: a failure leaves the lists empty
  const settings = useAsync(() => getCompose(api, host).catch(() => null), [api, host]);
  const volumes = useAsync(() => getVolumes(api, host).catch(() => null), [api, host]);
  const networks = useAsync(() => getNetworks(api, host).catch(() => null), [api, host]);
  const images = useAsync(() => getImages(api, host).catch(() => null), [api, host]);

  const back = (
    <button type="button" onClick={() => go({ form: undefined, container: mode === 'create' ? undefined : id ?? undefined })} className={BUTTON}>
      ← {t('docker.back')}
    </button>
  );
  if (!can.admin) return <div className="space-y-3">{back}<ErrorState title={t('docker.form.adminOnly')} /></div>;
  if (source.loading && !source.data) return <SkeletonPage label={t('docker.loading')} />;
  if (!source.data) return <div className="space-y-3">{back}<ErrorState title={t('docker.loadFailed')} error={source.error} onRetry={source.refetch} /></div>;

  return (
    <FormBody
      key={`${mode}:${id ?? ''}:${image ?? ''}`}
      mode={mode}
      id={id}
      go={go}
      back={back}
      loaded={source.data}
      allowPrivileged={settings.data?.allowPrivileged === true}
      bindMounts={settings.data?.bindMounts}
      volumeNames={(volumes.data?.volumes ?? []).map(v => v.name)}
      networkNames={(networks.data?.networks ?? []).map(n => n.name)}
      imageNames={(images.data?.images ?? []).filter(i => i.tags.length > 0).map(i => imageName(i.tags, i.shortId))}
    />
  );
}

interface BodyProps {
  mode: FormMode;
  id: string | null;
  go: Go;
  back: React.ReactNode;
  loaded: Loaded;
  allowPrivileged: boolean;
  bindMounts: string[] | undefined;
  volumeNames: string[];
  networkNames: string[];
  imageNames: string[];
}

function FormBody({ mode, id, go, back, loaded, allowPrivileged, bindMounts, volumeNames, networkNames, imageNames }: BodyProps) {
  const { t } = useI18n();
  const api = useApi();
  const { host } = useDocker();
  const issueText = useIssueText();
  const { confirm, dialog } = useConfirm();
  const editing = mode === 'edit';
  const [pull, setPull] = useState<PullPolicy>('missing');
  const [start, setStart] = useState(true);
  const [view, setView] = useState<'form' | 'json'>('form');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [opId, setOpId] = useState<string | null>(null);
  const { operations, track } = useOperations(['container-create', 'container-update'], () => undefined);
  const op = operations.find(o => o.id === opId);
  const context = useMemo(() => ({ allowPrivileged, bindMounts, original: loaded.original }), [allowPrivileged, bindMounts, loaded.original]);

  /** The spec to send and what is wrong with it, from the form or from the JSON text. */
  const build = (values: Values): { spec: ContainerSpec | null; issues: SpecIssue[] } => {
    if (view === 'form') {
      const { spec, issues } = formToSpec(values, { original: loaded.original, edit: editing });
      return { spec, issues: [...issues, ...validateSpec(spec, context)] };
    }
    try {
      const parsed: unknown = JSON.parse(values.json);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(t('docker.form.jsonObject'));
      return { spec: parsed as ContainerSpec, issues: validateSpec(parsed as ContainerSpec, context) };
    } catch (e) {
      return { spec: null, issues: [{ path: 'json', code: 'invalidJson', params: { name: e instanceof Error ? e.message : String(e) } }] };
    }
  };
  const initial = useMemo<Values>(() => ({ ...loaded.form, json: '' }), [loaded.form]);
  // Every rule of `validateSpec` (and the unreadable values of `formToSpec`), by the field it is about: the first issue is the field's error
  const form = useForm<Values>({
    initial,
    validate: values => {
      const out: Partial<Record<keyof Values, FormError>> = {};
      for (const issue of build(values).issues) {
        const key = fieldOf(issue.path, view);
        out[key] ??= issue.code === 'imageRequired' ? { key: 'formRequired' } : issueText(issue);
      }
      return out;
    },
  });
  const { spec: current, issues: allIssues } = useMemo(() => build(form.values), [form.values, view, context, loaded.original, editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const running = form.saving || op?.state === 'running';
  // An empty image is only reported once the person has been in the field (or tried to save)
  const issues = form.touched.has('image') || form.submitted ? allIssues : allIssues.filter(i => i.code !== 'imageRequired');
  const first = (path: string) => {
    const issue = issues.find(i => i.path === path);
    return issue ? issueText(issue) : undefined;
  };
  // A server refusal that names one of the fields (400 `{ error, field }`)
  const serverErrors = (Object.keys(form.values) as (keyof Values)[]).flatMap(name => (form.errors[name] === undefined ? [form.visibleError(name)] : [])).filter(Boolean) as string[];
  const patch: Patch = (key, value) => form.setValue(key, value as Values[typeof key]);

  const toJson = () => {
    form.setValue('json', JSON.stringify(formToSpec(form.values, { original: loaded.original, edit: editing }).spec, null, 2));
    setJsonError(null);
    setView('json');
  };
  const toForm = () => {
    try {
      const parsed: unknown = JSON.parse(form.values.json);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(t('docker.form.jsonObject'));
      const unknown = Object.keys(parsed).filter(k => !SPEC_FIELDS.has(k));
      if (unknown.length) throw new Error(t('docker.form.err.unknownField', { name: unknown.join(', ') }));
      const spec = parsed as ContainerSpec;
      form.setValues(specToForm({ ...spec, image: typeof spec.image === 'string' ? spec.image : '' }, { duplicate: mode === 'duplicate' }));
      setJsonError(null);
      setView('form');
    } catch (e) {
      setJsonError(e instanceof Error ? e.message : String(e));
    }
  };

  const save = async () => {
    if (!current) return;
    const { operation } = editing && id ? await updateContainer(api, id, { spec: current, pull }, host) : await createContainer(api, { spec: current, start, pull }, host);
    track(operation);
    setOpId(operation.id);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.valid || form.saving) {
      form.showAll();
      return;
    }
    // A container of a stack the Console does not manage: the next `compose up` of the stack undoes the change
    if (editing && loaded.warning && !(await confirm({ title: t('docker.ctn.warningTitle', { name: loaded.original?.name ?? id ?? '' }), message: loaded.warning, confirmLabel: t('docker.form.saveChanges'), tone: 'danger' }))) return;
    await form.handleSubmit(save)();
  };

  // The operation ended: open the resulting container (a failed one stays here with its error)
  const done = op?.state === 'done' ? op : undefined;
  useEffect(() => {
    if (done) go({ form: undefined, container: done.result?.container.id ?? id ?? undefined, view: undefined });
  }, [done, go, id]);

  const title = mode === 'create' ? t('docker.form.titleNew') : mode === 'edit' ? t('docker.form.titleEdit', { name: loaded.original?.name ?? id ?? '' }) : t('docker.form.titleDuplicate', { name: loaded.original?.name ?? id ?? '' });

  const runOptions = (
    <div className="flex flex-wrap items-end gap-3">
      <SelectField
        label={t('docker.form.pull')}
        value={pull}
        onChange={setPull}
        className="w-48"
        options={[{ value: 'missing', label: t('docker.form.pull.missing') }, { value: 'always', label: t('docker.form.pull.always') }, { value: 'never', label: t('docker.form.pull.never') }]}
      />
      {!editing && <Switch label={t('docker.form.start')} checked={start} onChange={setStart} />}
    </div>
  );

  return (
    <form id={form.formId} className="space-y-4" noValidate onSubmit={e => void submit(e)}>
      <datalist id="docker-list-volumes">{volumeNames.map(n => <option key={n} value={n} />)}</datalist>
      <datalist id="docker-list-networks">{['bridge', 'host', 'none', ...networkNames.filter(n => !['bridge', 'host', 'none'].includes(n))].map(n => <option key={n} value={n} />)}</datalist>
      <datalist id="docker-list-images">{imageNames.map(n => <option key={n} value={n} />)}</datalist>

      <div className="flex flex-wrap items-center gap-3">
        {back}
        <h3 className="text-base font-semibold text-heading break-all">{title}</h3>
        <div role="group" aria-label={t('docker.form.view')} className="ml-auto inline-flex rounded-lg border border-border overflow-hidden text-xs">
          <button type="button" aria-pressed={view === 'form'} onClick={() => (view === 'json' ? toForm() : undefined)} className={`px-3 py-1.5 ${view === 'form' ? 'bg-control text-heading font-medium' : 'text-muted hover:bg-control-hover'}`}>{t('docker.form.view.form')}</button>
          <button type="button" aria-pressed={view === 'json'} onClick={() => (view === 'form' ? toJson() : undefined)} className={`px-3 py-1.5 border-l border-border ${view === 'json' ? 'bg-control text-heading font-medium' : 'text-muted hover:bg-control-hover'}`}>{t('docker.form.view.json')}</button>
        </div>
      </div>

      {editing && loaded.warning && <p role="alert" className="text-sm text-warning border border-warning/40 rounded-lg px-3 py-2 break-words">{loaded.warning}</p>}
      {editing && <p className="text-xs text-muted">{t('docker.form.editHint')}</p>}
      {mode === 'duplicate' && <p className="text-xs text-muted">{t('docker.form.duplicateHint')}</p>}
      {jsonError && <p role="alert" className="text-sm text-error break-words">{jsonError}</p>}

      {view === 'json' ? (
        <div className="space-y-3">
          {runOptions}
          <label className="block text-xs text-muted space-y-1">
            {t('docker.form.json')}
            <textarea
              value={form.values.json}
              onChange={e => form.setValue('json', e.target.value)}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap="off"
              className={`${INPUT} ${MONO} min-h-[22rem] resize-y leading-5 whitespace-pre overflow-auto`}
            />
          </label>
          <ul className="space-y-0.5 text-xs text-error">{issues.map((i, n) => <li key={n}>{issueText(i)}</li>)}</ul>
        </div>
      ) : (
        <>
          <Issues issues={issues} roots={[...new Set(issues.map(i => i.path.split('.')[0]).filter(r => !SECTION_ROOTS.has(r)))]} />
          <GeneralSection form={form.values} patch={patch} editing={editing} first={first} imageList="docker-list-images" runOptions={runOptions} onImageBlur={() => form.touch('image')} issues={issues} />
          <PortsSection form={form.values} patch={patch} issues={issues} />
          <EnvSection form={form.values} patch={patch} issues={issues} />
          <VolumesSection form={form.values} patch={patch} issues={issues} bindMounts={bindMounts} />
          <NetworkSection form={form.values} patch={patch} issues={issues} />
          <RestartSection form={form.values} patch={patch} issues={issues} first={first} />
          <HealthSection form={form.values} patch={patch} issues={issues} />
          <AdvancedSection form={form.values} patch={patch} issues={issues} first={first} />
          <SecuritySection form={form.values} patch={patch} issues={issues} allowPrivileged={allowPrivileged} />
        </>
      )}

      {serverErrors.length > 0 && <ul role="alert" className="space-y-0.5 text-xs text-error">{serverErrors.map((m, n) => <li key={n}>{m}</li>)}</ul>}
      {form.submitError && <pre role="alert" className="m-0 p-2 rounded-lg bg-control text-xs font-mono text-error whitespace-pre-wrap break-words max-h-48 overflow-auto">{form.submitError}</pre>}
      <OperationsPanel operations={op ? [op] : []} />
      {op?.state === 'failed' && op.result && (
        <button type="button" className={BUTTON} onClick={() => go({ form: undefined, container: op.result?.container.id, view: undefined })}>
          {t('docker.form.openCreated', { name: op.result.container.name })}
        </button>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton form={form} labels={LABELS(t)} className={PRIMARY_BUTTON} disabled={running} savingLabel={t('docker.saving')}>
          {running ? t('docker.saving') : editing ? t('docker.form.saveChanges') : t('docker.form.create')}
        </SubmitButton>
        <button type="button" className={BUTTON} disabled={running} onClick={() => go({ form: undefined, container: mode === 'create' ? undefined : id ?? undefined })}>{t('docker.cancel')}</button>
        {issues.length > 0 && <span className="text-xs text-error">{t('docker.form.fixIssues', { count: issues.length })}</span>}
      </div>
      {dialog}
    </form>
  );
}

/** Visible names of the fields that can stop a save, for the button's reason ("Fill in: Image"). */
const LABELS = (t: ReturnType<typeof useI18n>['t']): Partial<Record<keyof Values, string>> => ({
  image: t('docker.form.image'), name: t('docker.col.name'), workdir: t('docker.form.workdir'), ports: t('docker.form.section.ports'), json: t('docker.form.json'),
});

/** Roots of issue paths a section shows itself (the rest is listed at the top of the form). */
const SECTION_ROOTS = new Set([
  'name', 'image', 'workdir', 'ports', 'env', 'mounts', 'networkMode', 'networks', 'extraHosts', 'maxRetries', 'memory', 'memorySwap', 'cpus', 'ulimits',
  'healthcheck', 'labels', 'stopTimeout', 'privileged', 'capAdd', 'devices', 'securityOpt', 'pidMode', 'ipcMode', 'usernsMode', 'cgroupnsMode',
]);

interface SectionProps {
  form: Form;
  patch: Patch;
  issues: SpecIssue[];
}

function GeneralSection({ form, patch, editing, first, imageList, runOptions, onImageBlur }: SectionProps & { editing: boolean; first: (path: string) => string | undefined; imageList: string; runOptions: React.ReactNode; onImageBlur: () => void }) {
  const { t } = useI18n();
  return (
    <Section id="general" title={t('docker.form.section.general')}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('docker.form.image')} value={form.image} onChange={v => patch('image', v)} error={first('image')} placeholder={t('docker.eg', { value: 'nginx:latest' })} mono list={imageList} autoFocus onBlur={onImageBlur} />
        <TextField label={t('docker.col.name')} value={form.name} onChange={v => patch('name', v)} error={first('name')} hint={editing ? t('docker.form.nameRenameHint') : t('docker.form.nameHint')} mono />
        <TextField label={t('docker.form.command')} value={form.command} onChange={v => patch('command', v)} hint={t('docker.form.commandHint')} mono />
        <TextField label={t('docker.form.entrypoint')} value={form.entrypoint} onChange={v => patch('entrypoint', v)} hint={t('docker.form.entrypointHint')} mono />
        <TextField label={t('docker.form.workdir')} value={form.workdir} onChange={v => patch('workdir', v)} error={first('workdir')} placeholder={t('docker.eg', { value: '/app' })} mono />
        <TextField label={t('docker.form.user')} value={form.user} onChange={v => patch('user', v)} placeholder={t('docker.eg', { value: '1000:1000' })} mono />
        {!editing && <TextField label={t('docker.form.platform')} value={form.platform} onChange={v => patch('platform', v)} placeholder={t('docker.eg', { value: 'linux/arm64' })} mono />}
      </div>
      {runOptions}
    </Section>
  );
}

function PortsSection({ form, patch, issues }: SectionProps) {
  const { t } = useI18n();
  return (
    <Section id="ports" title={t('docker.form.section.ports')}>
      <Issues issues={issues} roots={['ports']} />
      <Rows
        title={t('docker.form.port')}
        rows={form.ports}
        onChange={rows => patch('ports', rows)}
        blank={() => ({ ip: '', public: '', private: '', type: 'tcp' as const })}
        addLabel={t('docker.form.addPort')}
        render={(row, change, n) => (
          <>
            <Cell label={`${t('docker.form.port.ip')} ${n}`} placeholder={t('docker.form.port.ip')} value={row.ip} onChange={ip => change({ ip })} mono />
            <Cell label={`${t('docker.form.port.public')} ${n}`} placeholder={t('docker.form.port.public')} value={row.public} onChange={v => change({ public: v })} mono className="w-28" />
            <Cell label={`${t('docker.form.port.private')} ${n}`} placeholder={t('docker.form.port.private')} value={row.private} onChange={v => change({ private: v })} mono className="w-28" />
            <select aria-label={`${t('docker.form.port.type')} ${n}`} value={row.type} onChange={e => change({ type: e.target.value as 'tcp' | 'udp' | 'sctp' })} className={`${INPUT} w-24`}>
              <option value="tcp">tcp</option>
              <option value="udp">udp</option>
              <option value="sctp">sctp</option>
            </select>
          </>
        )}
      />
      <Switch label={t('docker.form.publishAll')} checked={form.publishAll} onChange={v => patch('publishAll', v)} hint={t('docker.form.publishAllHint')} />
    </Section>
  );
}

function EnvSection({ form, patch, issues }: SectionProps) {
  const { t } = useI18n();
  return (
    <Section id="env" title={t('docker.form.section.env')} hint={t('docker.form.envHint')}>
      <Issues issues={issues} roots={['env']} />
      <Rows
        title={t('docker.form.envVar')}
        rows={form.env}
        onChange={rows => patch('env', rows)}
        blank={() => ({ name: '', value: '', masked: false, needsValue: false })}
        addLabel={t('docker.form.addEnv')}
        render={(row, change, n) => (
          <>
            <Cell label={`${t('docker.form.env.name')} ${n}`} placeholder="NAME" value={row.name} onChange={name => change({ name })} mono className="flex-1 min-w-[8rem] sm:max-w-[16rem]" />
            <Cell
              label={`${t('docker.form.env.value')} ${n}`}
              placeholder={row.masked ? t('docker.form.env.kept') : row.needsValue ? t('docker.form.env.needsValue') : t('docker.form.env.value')}
              value={row.value}
              onChange={value => change({ value, masked: value === '' ? row.masked : false })}
              mono
              className="flex-[2] min-w-[10rem]"
            />
          </>
        )}
      />
    </Section>
  );
}

function VolumesSection({ form, patch, issues, bindMounts }: SectionProps & { bindMounts: string[] | undefined }) {
  const { t } = useI18n();
  return (
    <Section
      id="volumes"
      title={t('docker.form.section.volumes')}
      hint={bindMounts === undefined ? undefined : bindMounts.length === 0 ? t('docker.form.bindNone') : t('docker.form.bindAllowed', { folders: bindMounts.join(', ') })}
    >
      <Issues issues={issues} roots={['mounts']} />
      <Rows
        title={t('docker.form.mount')}
        rows={form.mounts}
        onChange={rows => patch('mounts', rows)}
        blank={() => ({ type: 'volume' as const, source: '', destination: '', readOnly: false, tmpfsSize: '' })}
        addLabel={t('docker.form.addMount')}
        render={(row, change, n) => (
          <>
            <select aria-label={`${t('docker.form.mount.type')} ${n}`} value={row.type} onChange={e => change({ type: e.target.value as typeof row.type })} className={`${INPUT} w-28`}>
              <option value="volume">{t('docker.form.mount.volume')}</option>
              <option value="bind">{t('docker.form.mount.bind')}</option>
              <option value="tmpfs">tmpfs</option>
            </select>
            {row.type !== 'tmpfs' && (
              <Cell
                label={`${t('docker.col.source')} ${n}`}
                placeholder={row.type === 'volume' ? t('docker.form.mount.volumeName') : t('docker.form.mount.hostPath')}
                value={row.source}
                onChange={source => change({ source })}
                list={row.type === 'volume' ? 'docker-list-volumes' : undefined}
                mono
                className="flex-1 min-w-[10rem]"
              />
            )}
            <Cell label={`${t('docker.col.destination')} ${n}`} placeholder={t('docker.eg', { value: '/data' })} value={row.destination} onChange={destination => change({ destination })} mono className="flex-1 min-w-[10rem]" />
            {row.type === 'tmpfs' && <Cell label={`${t('docker.form.mount.tmpfsSize')} ${n}`} placeholder={t('docker.eg', { value: '64m' })} value={row.tmpfsSize} onChange={tmpfsSize => change({ tmpfsSize })} mono className="w-28" />}
            <label className="inline-flex items-center gap-1.5 text-xs text-muted min-h-8">
              <input type="checkbox" role="switch" aria-label={`${t('docker.form.mount.readOnly')} ${n}`} checked={row.readOnly} onChange={e => change({ readOnly: e.target.checked })} />
              {t('docker.form.mount.readOnly')}
            </label>
          </>
        )}
      />
    </Section>
  );
}

function NetworkSection({ form, patch, issues }: SectionProps) {
  const { t } = useI18n();
  return (
    <Section id="network" title={t('docker.form.section.network')}>
      <Issues issues={issues} roots={['networkMode', 'networks', 'extraHosts']} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('docker.form.networkMode')} value={form.networkMode} onChange={v => patch('networkMode', v)} placeholder={t('docker.eg', { value: 'bridge' })} hint={t('docker.form.networkModeHint')} mono list="docker-list-networks" />
        <TextField label={t('docker.form.hostname')} value={form.hostname} onChange={v => patch('hostname', v)} mono />
        <TextField label={t('docker.form.domainname')} value={form.domainname} onChange={v => patch('domainname', v)} mono />
      </div>
      <Rows
        title={t('docker.form.network')}
        rows={form.networks}
        onChange={rows => patch('networks', rows)}
        blank={() => ({ name: '', aliases: '', ipv4: '', ipv6: '' })}
        addLabel={t('docker.form.addNetwork')}
        render={(row, change, n) => (
          <>
            <Cell label={`${t('docker.form.network.name')} ${n}`} placeholder={t('docker.form.network.name')} value={row.name} onChange={name => change({ name })} list="docker-list-networks" mono />
            <Cell label={`${t('docker.form.network.aliases')} ${n}`} placeholder={t('docker.form.network.aliases')} value={row.aliases} onChange={aliases => change({ aliases })} mono />
            <Cell label={`${t('docker.form.network.ipv4')} ${n}`} placeholder={t('docker.form.network.ipv4')} value={row.ipv4} onChange={ipv4 => change({ ipv4 })} mono className="w-36" />
            <Cell label={`${t('docker.form.network.ipv6')} ${n}`} placeholder={t('docker.form.network.ipv6')} value={row.ipv6} onChange={ipv6 => change({ ipv6 })} mono className="w-44" />
          </>
        )}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextArea label={t('docker.form.dns')} value={form.dns} onChange={v => patch('dns', v)} hint={t('docker.form.onePerLine')} />
        <TextArea label={t('docker.form.dnsSearch')} value={form.dnsSearch} onChange={v => patch('dnsSearch', v)} hint={t('docker.form.onePerLine')} />
        <TextArea label={t('docker.form.dnsOptions')} value={form.dnsOptions} onChange={v => patch('dnsOptions', v)} hint={t('docker.form.onePerLine')} />
        <TextArea label={t('docker.form.extraHosts')} value={form.extraHosts} onChange={v => patch('extraHosts', v)} hint={t('docker.form.extraHostsHint')} placeholder={t('docker.eg', { value: 'db.local:10.0.0.5' })} />
      </div>
    </Section>
  );
}

function RestartSection({ form, patch, issues, first }: SectionProps & { first: (path: string) => string | undefined }) {
  const { t } = useI18n();
  return (
    <Section id="restart" title={t('docker.form.section.restart')} hint={t('docker.form.sizeHint')}>
      <Issues issues={issues} roots={['maxRetries', 'ulimits']} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SelectField
          label={t('docker.form.restartPolicy')}
          value={form.restartPolicy}
          onChange={v => patch('restartPolicy', v)}
          options={[
            { value: 'no', label: t('docker.form.restart.no') },
            { value: 'always', label: t('docker.form.restart.always') },
            { value: 'unless-stopped', label: t('docker.form.restart.unlessStopped') },
            { value: 'on-failure', label: t('docker.form.restart.onFailure') },
          ]}
        />
        {form.restartPolicy === 'on-failure' && <TextField label={t('docker.form.maxRetries')} value={form.maxRetries} onChange={v => patch('maxRetries', v)} mono placeholder="0-100" />}
        <TextField label={t('docker.form.memory')} value={form.memory} onChange={v => patch('memory', v)} error={first('memory')} placeholder={t('docker.eg', { value: '512m' })} mono />
        <TextField label={t('docker.form.memoryReservation')} value={form.memoryReservation} onChange={v => patch('memoryReservation', v)} placeholder={t('docker.eg', { value: '256m' })} mono />
        <TextField label={t('docker.form.memorySwap')} value={form.memorySwap} onChange={v => patch('memorySwap', v)} error={first('memorySwap')} placeholder={t('docker.eg', { value: '1g' })} hint={t('docker.form.memorySwapHint')} mono />
        <TextField label={t('docker.form.cpus')} value={form.cpus} onChange={v => patch('cpus', v)} error={first('cpus')} placeholder={t('docker.eg', { value: '1.5' })} mono />
        <TextField label={t('docker.form.cpuShares')} value={form.cpuShares} onChange={v => patch('cpuShares', v)} placeholder={t('docker.eg', { value: '1024' })} mono />
        <TextField label={t('docker.form.cpusetCpus')} value={form.cpusetCpus} onChange={v => patch('cpusetCpus', v)} placeholder={t('docker.eg', { value: '0-1' })} mono />
        <TextField label={t('docker.form.pidsLimit')} value={form.pidsLimit} onChange={v => patch('pidsLimit', v)} placeholder={t('docker.eg', { value: '200' })} mono />
        <TextField label={t('docker.form.shmSize')} value={form.shmSize} onChange={v => patch('shmSize', v)} placeholder={t('docker.eg', { value: '64m' })} mono />
      </div>
      <Rows
        title={t('docker.form.ulimit')}
        rows={form.ulimits}
        onChange={rows => patch('ulimits', rows)}
        blank={() => ({ name: '', soft: '', hard: '' })}
        addLabel={t('docker.form.addUlimit')}
        render={(row, change, n) => (
          <>
            <Cell label={`${t('docker.form.ulimit.name')} ${n}`} placeholder={t('docker.eg', { value: 'nofile' })} value={row.name} onChange={name => change({ name })} mono />
            <Cell label={`${t('docker.form.ulimit.soft')} ${n}`} placeholder={t('docker.form.ulimit.soft')} value={row.soft} onChange={soft => change({ soft })} mono className="w-32" />
            <Cell label={`${t('docker.form.ulimit.hard')} ${n}`} placeholder={t('docker.form.ulimit.hard')} value={row.hard} onChange={hard => change({ hard })} mono className="w-32" />
          </>
        )}
      />
    </Section>
  );
}

function HealthSection({ form, patch, issues }: SectionProps) {
  const { t } = useI18n();
  return (
    <Section id="health" title={t('docker.form.section.health')}>
      <Issues issues={issues} roots={['healthcheck']} />
      <SelectField
        label={t('docker.form.hcMode')}
        value={form.hcMode}
        onChange={v => patch('hcMode', v)}
        className="max-w-xs"
        options={[
          { value: 'inherit', label: t('docker.form.hc.inherit') },
          { value: 'custom', label: t('docker.form.hc.custom') },
          { value: 'none', label: t('docker.form.hc.none') },
        ]}
      />
      {form.hcMode === 'custom' && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField label={t('docker.form.hcKind')} value={form.hcKind} onChange={v => patch('hcKind', v)} options={[{ value: 'CMD-SHELL', label: t('docker.form.hc.shell') }, { value: 'CMD', label: t('docker.form.hc.cmd') }]} />
          <TextField className="sm:col-span-2 lg:col-span-3" label={t('docker.form.hcTest')} value={form.hcTest} onChange={v => patch('hcTest', v)} placeholder={t('docker.eg', { value: 'curl -f http://localhost/ || exit 1' })} mono />
          <TextField label={t('docker.form.hcInterval')} value={form.hcInterval} onChange={v => patch('hcInterval', v)} placeholder={t('docker.eg', { value: '30s' })} hint={t('docker.form.durationHint')} mono />
          <TextField label={t('docker.form.hcTimeout')} value={form.hcTimeout} onChange={v => patch('hcTimeout', v)} placeholder={t('docker.eg', { value: '5s' })} mono />
          <TextField label={t('docker.form.hcStartPeriod')} value={form.hcStartPeriod} onChange={v => patch('hcStartPeriod', v)} placeholder={t('docker.eg', { value: '10s' })} mono />
          <TextField label={t('docker.form.hcRetries')} value={form.hcRetries} onChange={v => patch('hcRetries', v)} placeholder={t('docker.eg', { value: '3' })} mono />
        </div>
      )}
    </Section>
  );
}

function AdvancedSection({ form, patch, issues, first }: SectionProps & { first: (path: string) => string | undefined }) {
  const { t } = useI18n();
  const pairs = (title: string, key: 'labels' | 'logOptions' | 'sysctls', add: string) => (
    <Rows
      title={title}
      rows={form[key]}
      onChange={rows => patch(key, rows)}
      blank={() => ({ key: '', value: '' })}
      addLabel={add}
      render={(row, change, n) => (
        <>
          <Cell label={`${t('docker.form.key')} ${title} ${n}`} placeholder={t('docker.form.key')} value={row.key} onChange={k => change({ key: k })} mono />
          <Cell label={`${t('docker.form.value')} ${title} ${n}`} placeholder={t('docker.form.value')} value={row.value} onChange={value => change({ value })} mono className="flex-[2] min-w-[10rem]" />
        </>
      )}
    />
  );
  return (
    <Section id="advanced" title={t('docker.form.section.advanced')}>
      <Issues issues={issues} roots={['labels', 'stopTimeout']} />
      <h5 className="text-xs text-muted">{t('docker.form.labels')}</h5>
      {pairs(t('docker.form.label'), 'labels', t('docker.form.addLabel'))}
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label={t('docker.form.logDriver')} value={form.logDriver} onChange={v => patch('logDriver', v)} placeholder={t('docker.eg', { value: 'json-file' })} mono />
        <TextField label={t('docker.form.stopSignal')} value={form.stopSignal} onChange={v => patch('stopSignal', v)} placeholder={t('docker.eg', { value: 'SIGTERM' })} mono />
        <TextField label={t('docker.form.stopTimeout')} value={form.stopTimeout} onChange={v => patch('stopTimeout', v)} error={first('stopTimeout')} placeholder={t('docker.eg', { value: '10' })} mono />
      </div>
      <h5 className="text-xs text-muted">{t('docker.form.logOptions')}</h5>
      {pairs(t('docker.form.logOption'), 'logOptions', t('docker.form.addLogOption'))}
      <h5 className="text-xs text-muted">{t('docker.form.sysctls')}</h5>
      {pairs(t('docker.form.sysctl'), 'sysctls', t('docker.form.addSysctl'))}
      <div className="grid gap-1 sm:grid-cols-2">
        <Switch label={t('docker.form.tty')} checked={form.tty} onChange={v => patch('tty', v)} />
        <Switch label={t('docker.form.openStdin')} checked={form.openStdin} onChange={v => patch('openStdin', v)} />
        <Switch label={t('docker.form.init')} checked={form.init} onChange={v => patch('init', v)} />
        <Switch label={t('docker.form.readOnlyRootfs')} checked={form.readOnlyRootfs} onChange={v => patch('readOnlyRootfs', v)} />
        <Switch label={t('docker.form.autoRemove')} checked={form.autoRemove} onChange={v => patch('autoRemove', v)} />
      </div>
    </Section>
  );
}

function SecuritySection({ form, patch, issues, allowPrivileged }: SectionProps & { allowPrivileged: boolean }) {
  const { t } = useI18n();
  if (!allowPrivileged) {
    return (
      <Section id="security" title={t('docker.form.section.security')}>
        <Issues issues={issues} roots={['privileged', 'capAdd', 'devices', 'securityOpt', 'pidMode', 'ipcMode', 'usernsMode', 'cgroupnsMode']} />
        <p className="text-sm text-muted">{t('docker.form.securityOff')}</p>
      </Section>
    );
  }
  return (
    <Section id="security" title={t('docker.form.section.security')} hint={t('docker.form.securityHint')}>
      <Issues issues={issues} roots={['privileged', 'capAdd', 'devices', 'securityOpt', 'pidMode', 'ipcMode', 'usernsMode', 'cgroupnsMode']} />
      <Switch label={t('docker.form.privileged')} checked={form.privileged} onChange={v => patch('privileged', v)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('docker.form.capAdd')} value={form.capAdd} onChange={v => patch('capAdd', v)} placeholder={t('docker.eg', { value: 'NET_ADMIN SYS_TIME' })} hint={t('docker.form.capsHint')} mono />
        <TextField label={t('docker.form.capDrop')} value={form.capDrop} onChange={v => patch('capDrop', v)} placeholder={t('docker.eg', { value: 'ALL' })} mono />
        <TextArea label={t('docker.form.securityOpt')} value={form.securityOpt} onChange={v => patch('securityOpt', v)} hint={t('docker.form.onePerLine')} placeholder={t('docker.eg', { value: 'no-new-privileges:true' })} />
        <div className="grid gap-3 grid-cols-2">
          <TextField label={t('docker.form.pidMode')} value={form.pidMode} onChange={v => patch('pidMode', v)} placeholder={t('docker.eg', { value: 'host' })} mono />
          <TextField label={t('docker.form.ipcMode')} value={form.ipcMode} onChange={v => patch('ipcMode', v)} placeholder={t('docker.eg', { value: 'host' })} mono />
          <TextField label={t('docker.form.usernsMode')} value={form.usernsMode} onChange={v => patch('usernsMode', v)} placeholder={t('docker.eg', { value: 'host' })} mono />
          <TextField label={t('docker.form.cgroupnsMode')} value={form.cgroupnsMode} onChange={v => patch('cgroupnsMode', v)} placeholder={t('docker.eg', { value: 'host' })} mono />
        </div>
      </div>
      <Rows
        title={t('docker.form.device')}
        rows={form.devices}
        onChange={rows => patch('devices', rows)}
        blank={() => ({ host: '', container: '', permissions: '' })}
        addLabel={t('docker.form.addDevice')}
        render={(row, change, n) => (
          <>
            <Cell label={`${t('docker.form.device.host')} ${n}`} placeholder={t('docker.eg', { value: '/dev/ttyUSB0' })} value={row.host} onChange={host => change({ host })} mono />
            <Cell label={`${t('docker.form.device.container')} ${n}`} placeholder={t('docker.form.device.container')} value={row.container} onChange={container => change({ container })} mono />
            <Cell label={`${t('docker.form.device.permissions')} ${n}`} placeholder={t('docker.eg', { value: 'rwm' })} value={row.permissions} onChange={permissions => change({ permissions })} mono className="w-24" />
          </>
        )}
      />
    </Section>
  );
}
