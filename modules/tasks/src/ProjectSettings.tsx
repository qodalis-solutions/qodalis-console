import { useCallback, useEffect, useState } from 'react';
import {
  ErrorState, ExtensionLink, FormField, Modal, SkeletonList, SubmitButton, maxLength, required, useApi, useConfirm, useConsole, useForm, useLiveReload,
} from '@qodalis/console-kit';
import { archiveProject, deleteProject, errorCode, errorMessage, getProject, updateProject } from './api';
import { useTasks } from './context';
import { useI18n } from './i18n';
import { LabelsEditor, MembersEditor, StatusesEditor } from './settingsParts';
import { projectAbilities } from './taskView';
import { BUTTON, DANGER_BUTTON, INPUT, Tabs } from './ui';
import type { Project } from './types';

const SECTIONS = ['general', 'members', 'statuses', 'labels'] as const;
type Section = (typeof SECTIONS)[number];

/** `/projects/KEY`: the project's settings (`?section=`): general and archive, members, statuses with their order, labels. Read-only without the admin role. */
export default function ProjectSettings({ projectKey }: { projectKey: string }) {
  const { t } = useI18n();
  const api = useApi();
  const { params, setQuery, reloadProjects, can } = useTasks();
  const section: Section = (SECTIONS as readonly string[]).includes(params.get('section') ?? '') ? (params.get('section') as Section) : 'general';
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    getProject(api, projectKey).then(p => { setProject(p); setError(null); }, e => setError(e));
  }, [api, projectKey]);
  useEffect(load, [load]);
  useLiveReload('task:project-changed', load, { delay: 800, filter: e => e.projectKey === projectKey });

  if (error && !project) return <ErrorState title={t('tasks.settings.loadFailed')} error={error} onRetry={load} />;
  if (!project) return <SkeletonList items={4} label={t('tasks.loading')} />;
  const abilities = projectAbilities(project);
  const changed = () => { load(); reloadProjects(); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ExtensionLink to="/projects" className={BUTTON}>{t('tasks.settings.back')}</ExtensionLink>
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-heading"><span className="mr-2 font-mono text-sm text-muted">{project.key}</span>{project.name}</h2>
      </div>
      {!abilities.manage && (
        <p role="note" className="rounded-lg border border-border bg-control px-3 py-2 text-xs text-muted">{t('tasks.settings.readonly', { role: t(`tasks.role.${project.role}` as const) })}</p>
      )}
      <Tabs
        label={t('tasks.settings.sections')}
        active={section}
        onChange={id => setQuery({ section: id === 'general' ? undefined : id })}
        tabs={SECTIONS.map(id => ({ id, label: t(`tasks.settings.${id}` as const) }))}
      />
      <div role="tabpanel" aria-labelledby={`tab-${section}`} className="max-w-3xl">
        {section === 'general' && <General project={project} manage={abilities.manage} admin={can.admin} onChanged={changed} />}
        {section === 'members' && <MembersEditor project={project} manage={abilities.manage} onChanged={changed} />}
        {section === 'statuses' && <StatusesEditor project={project} manage={abilities.manage} onChanged={changed} />}
        {section === 'labels' && <LabelsEditor project={project} manage={abilities.manage} onChanged={changed} />}
      </div>
    </div>
  );
}

function General({ project, manage, admin, onChanged }: { project: Project; manage: boolean; admin: boolean; onChanged: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { go } = useTasks();
  const { confirm, dialog } = useConfirm();
  const [deleting, setDeleting] = useState(false);
  const form = useForm({
    initial: { name: project.name, description: project.description, private: project.private },
    rules: { name: [required(), maxLength(100)], description: maxLength(5000) },
  });
  useEffect(() => { form.reset({ name: project.name, description: project.description, private: project.private }); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.version, project.id]);

  const save = form.handleSubmit(async v => {
    try {
      await updateProject(api, project.key, { name: v.name.trim(), description: v.description, private: v.private, expectedVersion: project.version });
      notify(t('tasks.settings.saved'), 'success');
      onChanged();
    } catch (e) {
      if (errorCode(e) === 'conflict') {
        notify(t('tasks.conflict.title'), 'error');
        onChanged();
      } else {
        throw e;
      }
    }
  });

  const toggleArchive = () =>
    void confirm({
      title: t(project.archived ? 'tasks.settings.unarchiveTitle' : 'tasks.settings.archiveTitle', { key: project.key }),
      message: t(project.archived ? 'tasks.settings.unarchiveMessage' : 'tasks.settings.archiveMessage'),
      confirmLabel: t(project.archived ? 'tasks.settings.unarchive' : 'tasks.settings.archive'),
      onConfirm: async () => {
        try {
          await archiveProject(api, project.key, !project.archived);
          onChanged();
        } catch (e) {
          notify(errorMessage(e), 'error');
        }
      },
    });

  return (
    <div className="space-y-6">
      {dialog}
      <form id={form.formId} noValidate onSubmit={save} className="space-y-3">
        <FormField form={form} name="name" label={t('tasks.project.name')} required>{p => <input {...p} disabled={!manage} className={INPUT} />}</FormField>
        <FormField form={form} name="description" label={t('tasks.project.description')}>{p => <textarea {...p} disabled={!manage} rows={3} className={INPUT} />}</FormField>
        <label className="flex items-start gap-2 text-xs text-muted">
          <input type="checkbox" disabled={!manage} checked={form.values.private} onChange={e => form.setValue('private', e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--qcli-primary)]" />
          <span><span className="text-text">{t('tasks.project.private')}</span><br />{t('tasks.project.privateHint')}</span>
        </label>
        {form.submitError && <p role="alert" className="text-xs text-error">{form.submitError}</p>}
        {manage && <SubmitButton form={form} requireDirty labels={{ name: t('tasks.project.name') }}>{t('tasks.save')}</SubmitButton>}
      </form>
      {manage && (
        <section className="space-y-2 border-t border-border pt-4" aria-labelledby="project-archive">
          <h3 id="project-archive" className="text-sm font-semibold text-heading">{t(project.archived ? 'tasks.settings.archivedHeading' : 'tasks.settings.archiveHeading')}</h3>
          <p className="text-xs text-muted">{t(project.archived ? 'tasks.settings.archivedHint' : 'tasks.settings.archiveHint')}</p>
          <button type="button" className={BUTTON} onClick={toggleArchive}>{t(project.archived ? 'tasks.settings.unarchive' : 'tasks.settings.archive')}</button>
        </section>
      )}
      {admin && (
        <section className="space-y-2 border-t border-border pt-4" aria-labelledby="project-delete">
          <h3 id="project-delete" className="text-sm font-semibold text-error">{t('tasks.settings.deleteHeading')}</h3>
          <p className="text-xs text-muted">{t('tasks.settings.deleteHint')}</p>
          <button type="button" className={DANGER_BUTTON} onClick={() => setDeleting(true)}>{t('tasks.settings.delete')}</button>
        </section>
      )}
      {deleting && <DeleteProject project={project} onClose={() => setDeleting(false)} onDeleted={() => { onChanged(); go('/projects'); }} />}
    </div>
  );
}

/** The key typed as the confirmation (spec section 4): a project goes with all its tasks. */
function DeleteProject({ project, onClose, onDeleted }: { project: Project; onClose: () => void; onDeleted: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = typed === project.key;
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t('tasks.settings.deleteTitle', { key: project.key })}
      actions={(
        <>
          <button type="button" className={BUTTON} onClick={onClose}>{t('tasks.cancel')}</button>
          <button
            type="button"
            className={DANGER_BUTTON}
            disabled={!ok || busy}
            title={ok ? undefined : t('tasks.settings.deleteTypeKey', { key: project.key })}
            onClick={async () => {
              setBusy(true);
              try {
                await deleteProject(api, project.key);
                notify(t('tasks.settings.deleted', { key: project.key }), 'success');
                onDeleted();
              } catch (e) {
                notify(errorMessage(e), 'error');
                setBusy(false);
              }
            }}
          >
            {t('tasks.settings.delete')}
          </button>
        </>
      )}
    >
      <div className="space-y-2">
        <p className="text-sm text-text">{t('tasks.settings.deleteMessage', { count: project.taskCount ?? 0 })}</p>
        <label className="block text-xs text-muted" htmlFor="delete-confirm">{t('tasks.settings.deleteTypeKey', { key: project.key })}</label>
        <input id="delete-confirm" value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" className={`${INPUT} font-mono`} />
      </div>
    </Modal>
  );
}

