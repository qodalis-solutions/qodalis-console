import { FormDialog, FormField, required, useApi, useForm } from '@qodalis/console-kit';
import { createGroup, updateGroup, type CliPermission, type Group } from './api';
import { useI18n } from './i18n';
import { nameRules } from './nameRule';
import { groupPermissions, parsePermissions } from './permissions';
import { INPUT, LABEL } from './ui';

interface Props {
  /** The group to edit, or `new` to create one (the page mounts the dialog while open, keyed by it). */
  target: Group | 'new';
  /** Every permission the server declares (empty: only the typed ones). */
  catalog: CliPermission[];
  onClose: () => void;
  onSaved: () => void;
}

/** Creates a group (name, description, permissions) or edits one (description, permissions; the name stays). */
export default function GroupModal({ target, catalog, onClose, onSaved }: Props) {
  const { t } = useI18n();
  const api = useApi();
  const creating = target === 'new';
  const existing = target === 'new' ? null : target;
  const known = new Set(catalog.map(e => e.name.toLowerCase()));
  const initial = existing?.permissions ?? [];
  const form = useForm({
    initial: {
      name: existing?.name ?? '',
      description: existing?.description ?? '',
      permissions: [...new Set(initial.filter(p => known.has(p.toLowerCase())).map(p => p.toLowerCase()))],
      // Wildcards (`*`, `jobs:*`) and permissions the catalog does not list go in the field
      other: initial.filter(p => !known.has(p.toLowerCase())).join(', '),
    },
    rules: { name: creating ? nameRules(t('users.nameInvalid')) : required() },
  });
  const { values } = form;

  const toggle = (permission: string) => form.setValue('permissions', values.permissions.includes(permission) ? values.permissions.filter(p => p !== permission) : [...values.permissions, permission]);

  async function submit(v: typeof values) {
    const permissions = [...new Set([...v.permissions, ...parsePermissions(v.other)])];
    if (target === 'new') await createGroup(api, { name: v.name.trim(), description: v.description.trim(), permissions });
    else await updateGroup(api, target.name, { description: v.description.trim(), permissions });
    onSaved();
  }

  const sections = groupPermissions(catalog);
  const permissionsError = form.visibleError('permissions');
  return (
    <FormDialog
      onClose={onClose}
      size="lg"
      title={creating ? t('users.newGroupTitle') : t('users.editGroupTitle', { name: existing?.name ?? '' })}
      form={form}
      onSubmit={submit}
      labels={{ name: t('users.groupName') }}
      submitLabel={creating ? t('users.create') : t('users.save')}
      cancelLabel={t('users.cancel')}
    >
      <FormField form={form} name="name" label={t('users.groupName')}>
        {p => <input {...p} disabled={!creating} className={`${INPUT} font-mono`} autoComplete="off" autoFocus={creating} />}
      </FormField>
      <FormField form={form} name="description" label={t('users.description')}>
        {p => <input {...p} className={INPUT} autoComplete="off" />}
      </FormField>
      <fieldset>
        <legend className={LABEL}>{t('users.permissions')}</legend>
        {sections.length > 0 && (
          <div className="max-h-72 overflow-y-auto space-y-3 p-3 rounded-lg border border-border bg-surface">
            {sections.map(({ group, entries }) => (
              <section key={group}>
                <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted mb-1.5">{group}</h4>
                <div className="space-y-1">
                  {entries.map(entry => (
                    <label key={entry.name} className="flex items-start gap-2 text-sm text-text">
                      <input type="checkbox" checked={values.permissions.includes(entry.name.toLowerCase())} onChange={() => toggle(entry.name.toLowerCase())} className="accent-primary mt-0.5" />
                      <span>
                        <span className="font-mono text-xs">{entry.name}</span>
                        <span className="block text-[11px] text-subtle">{entry.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        {typeof permissionsError === 'string' && <p role="alert" className="mt-1 text-xs text-error break-words">{permissionsError}</p>}
      </fieldset>
      <FormField form={form} name="other" label={sections.length ? t('users.otherPermissions') : t('users.permissions')} hint={t('users.otherPermissionsHint')}>
        {p => (
          <textarea
            {...p}
            placeholder="jobs:*, deploy:run"
            rows={2}
            spellCheck={false}
            autoCapitalize="off"
            className={`${INPUT} font-mono text-xs resize-y`}
          />
        )}
      </FormField>
    </FormDialog>
  );
}
