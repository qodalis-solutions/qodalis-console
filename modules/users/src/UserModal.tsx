import { FormDialog, FormField, email as emailRule, required, useApi, useForm } from '@qodalis/console-kit';
import { createUser, setPassword, updateUser, type Group, type User } from './api';
import { useI18n } from './i18n';
import { nameRules } from './nameRule';
import { INPUT, LABEL } from './ui';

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

  const toggle = (group: string) => form.setValue('groups', values.groups.includes(group) ? values.groups.filter(g => g !== group) : [...values.groups, group]);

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
      <fieldset>
        <legend className={LABEL}>{t('users.groups')}</legend>
        {groups.length === 0 ? (
          <p className="text-xs text-subtle">{t('users.noGroups')}</p>
        ) : (
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {groups.map(g => (
              <label key={g.id} className="inline-flex items-center gap-2 text-sm text-text" title={g.description}>
                <input type="checkbox" checked={values.groups.includes(g.name)} onChange={() => toggle(g.name)} className="accent-primary" />
                {g.name}
              </label>
            ))}
          </div>
        )}
        {creating && <p className="mt-1 text-[11px] text-subtle">{t('users.groupsDefault')}</p>}
        {typeof form.visibleError('groups') === 'string' && <p role="alert" className="mt-1 text-xs text-error break-words">{form.visibleError('groups') as string}</p>}
      </fieldset>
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
    </FormDialog>
  );
}
