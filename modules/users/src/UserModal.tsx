import { FormDialog, FormField, MultiSelectField, email as emailRule, required, useApi, useForm } from '@qodalis/console-kit';
import { createUser, setPassword, updateUser, type Group, type User } from './api';
import { useI18n } from './i18n';
import { nameRules } from './nameRule';
import { INPUT, LABEL } from './ui';
import LinkedAccounts from './LinkedAccounts';

interface Props {
  /** The user to edit, or `new` to create one (the page mounts the dialog while open, keyed by it). */
  target: User | 'new';
  groups: Group[];
  /** Passwords are set here (the Console's own sign-in); otherwise the host application owns them. */
  passwords: boolean;
  onClose: () => void;
  onSaved: () => void;
}

/**
 * Creates a user (name, email, groups, optionally a first password, temporary by default) or edits one (name,
 * email, groups, disabled). The server checks names, emails and who may add which group.
 */
export default function UserModal({ target, groups, passwords, onClose, onSaved }: Props) {
  const { t } = useI18n();
  const api = useApi();
  const creating = target === 'new';
  const existing = target === 'new' ? null : target;
  const form = useForm({
    initial: {
      name: existing?.name ?? '',
      email: existing?.email ?? '',
      groups: [...new Set(existing?.groups ?? [])],
      disabled: existing?.disabled ?? false,
      password: '',
      temporary: true,
    },
    rules: { name: nameRules(t('users.nameInvalid')), email: [required(), emailRule()] },
  });
  const { values } = form;

  async function submit(v: typeof values) {
    // Groups the list does not show (a group deleted meanwhile) stay as they were
    const input = { name: v.name.trim(), email: v.email.trim(), groups: v.groups, disabled: v.disabled };
    if (target === 'new') {
      const created = await createUser(api, input);
      if (passwords && v.password) await setPassword(api, created.id, v.password, v.temporary);
    } else {
      await updateUser(api, target.id, input);
    }
    onSaved();
  }

  return (
    <FormDialog
      onClose={onClose}
      title={creating ? t('users.newUserTitle') : t('users.editTitle', { name: existing?.name ?? '' })}
      form={form}
      onSubmit={submit}
      labels={{ name: t('users.name'), email: t('users.email') }}
      submitLabel={creating ? t('users.create') : t('users.save')}
      cancelLabel={t('users.cancel')}
    >
      <FormField form={form} name="name" label={t('users.name')}>
        {p => <input {...p} className={INPUT} autoComplete="off" autoFocus />}
      </FormField>
      <FormField form={form} name="email" label={t('users.email')}>
        {p => <input {...p} type="email" className={INPUT} autoComplete="off" />}
      </FormField>
      {groups.length === 0 ? (
        <div>
          <span className={LABEL}>{t('users.groups')}</span>
          <p className="text-xs text-subtle">{t('users.noGroups')}</p>
        </div>
      ) : (
        <MultiSelectField
          form={form}
          name="groups"
          label={t('users.groups')}
          hint={creating ? t('users.groupsDefault') : undefined}
          options={groups.map(g => ({ value: g.name, label: g.name, description: g.description || undefined }))}
        />
      )}
      <label className="inline-flex items-center gap-2 text-sm text-text">
        <input type="checkbox" checked={values.disabled} onChange={e => form.setValue('disabled', e.target.checked)} className="accent-primary" />
        {t('users.disabledLabel')}
      </label>
      {creating && passwords && (
        <div className="space-y-2">
          <FormField form={form} name="password" label={t('users.firstPassword')} hint={t('users.firstPasswordHint')}>
            {p => <input {...p} type="password" autoComplete="new-password" className={INPUT} />}
          </FormField>
          {values.password && (
            <label className="inline-flex items-center gap-2 text-sm text-text">
              <input type="checkbox" checked={values.temporary} onChange={e => form.setValue('temporary', e.target.checked)} className="accent-primary" />
              {t('users.temporary')}
            </label>
          )}
        </div>
      )}
      {existing && <LinkedAccounts user={existing} />}
    </FormDialog>
  );
}
