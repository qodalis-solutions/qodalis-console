import { FormDialog, FormField, PermissionMultiSelectField, required, useApi, useForm } from '@qodalis/console-kit';
import { createGroup, updateGroup, type Group } from './api';
import { useI18n } from './i18n';
import { nameRules } from './nameRule';
import { INPUT } from './ui';

interface Props {
  /** The group to edit, or `new` to create one (the page mounts the dialog while open, keyed by it). */
  target: Group | 'new';
  onClose: () => void;
  onSaved: () => void;
}

/** Creates a group (name, description, permissions) or edits one (description, permissions; the name stays). */
export default function GroupModal({ target, onClose, onSaved }: Props) {
  const { t } = useI18n();
  const api = useApi();
  const creating = target === 'new';
  const existing = target === 'new' ? null : target;
  const form = useForm({
    initial: {
      name: existing?.name ?? '',
      description: existing?.description ?? '',
      // Wildcards (`*`, `jobs:*`) and permissions the catalog does not list show as chips too
      permissions: [...new Set((existing?.permissions ?? []).map(p => p.toLowerCase()))],
    },
    rules: { name: creating ? nameRules(t('users.nameInvalid')) : required() },
  });

  async function submit(v: typeof form.values) {
    const permissions = [...new Set(v.permissions)];
    if (target === 'new') await createGroup(api, { name: v.name.trim(), description: v.description.trim(), permissions });
    else await updateGroup(api, target.name, { description: v.description.trim(), permissions });
    onSaved();
  }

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
      <PermissionMultiSelectField form={form} name="permissions" label={t('users.permissions')} all allowWildcard clearable />
    </FormDialog>
  );
}
