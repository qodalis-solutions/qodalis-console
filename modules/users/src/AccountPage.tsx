import {
  ChipList, ErrorState, FormField, PageHeader, SkeletonGroup, Skeleton, SubmitButton, custom, email as emailRule, required, useApi, useAsync, useConsole, useForm, usePermissionCatalog,
} from '@qodalis/console-kit';
import {
  changeOwnPassword, errorMessage, getAuthMode, getCurrentSession, updateUser, type CurrentSession,
} from './api';
import { useI18n } from './i18n';
import { canChangePassword, groupPermissions } from './permissions';
import { CARD, CHIP, ERROR, INPUT, NOTICE } from './ui';
import SignInMethods, { useIdentityCallback, useIdentityLinks } from './SignInMethods';

/**
 * The signed-in user's own page (`/x/account`, in the account menu): their profile (email editable), their password
 * when this server keeps it (not when the host application signs users in or manages them), and what they may do.
 */
export default function AccountPage() {
  const { t } = useI18n();
  const api = useApi();
  const { data, loading, error, refresh } = useAsync(async () => {
    const [session, mode] = await Promise.all([
      getCurrentSession(api),
      getAuthMode(api).then(m => m.mode, () => 'password' as const),
    ]);
    return { session, authMode: mode === 'external' ? 'external' as const : 'password' as const };
  }, [api]);
  // Shared by the password form (no current password when none is set) and the sign-in methods card
  const identity = useIdentityLinks();
  // Read and cleaned from the address here, not in the card: the card waits for the page's data
  const callback = useIdentityCallback();
  // Servers without the Identity plugin (404) have a password; so does anyone whose links could not be read
  const hasPassword = identity.data ? identity.data.hasPassword : true;

  return (
    <div>
      <PageHeader title={t('users.accountTitle')} subtitle={data?.session.user.name ?? t('users.loadingPage')} />
      <div className="p-4 sm:p-6 grid gap-4 lg:grid-cols-2 items-start">
        {loading && !data && (
          <SkeletonGroup label={t('users.loading')} className="contents">
            {[3, 4, 2].map((rows, i) => (
              <div key={i} className="bg-surface border border-border rounded-xl p-5 space-y-3">
                <Skeleton className="h-4 w-32" />
                {Array.from({ length: rows }, (_, r) => <Skeleton key={r} className="h-8 w-full rounded-lg" />)}
              </div>
            ))}
          </SkeletonGroup>
        )}
        {error && <ErrorState className="lg:col-span-2" title={t('users.error', { message: errorMessage(new Error(error)) })} onRetry={refresh} />}
        {data && !(identity.loading && !identity.data) && (
          <>
            <Profile key={data.session.user.email} session={data.session} onSaved={refresh} />
            <Password key={hasPassword ? 'change' : 'set'} session={data.session} authMode={data.authMode} hasPassword={hasPassword} refreshIdentity={identity.refresh} />
            <SignInMethods identity={identity} callback={callback} />
            <Permissions session={data.session} />
          </>
        )}
      </div>
    </div>
  );
}

function Profile({ session, onSaved }: { session: CurrentSession; onSaved: () => void }) {
  const { t, formatDate, formatRelative } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { user } = session;
  const form = useForm({ initial: { email: user.email }, rules: { email: [required(), emailRule()] } });

  async function save(v: typeof form.values) {
    await updateUser(api, user.id, { email: v.email.trim() });
    notify(t('users.profileSaved'), 'success');
    onSaved();
  }

  return (
    <section className={CARD} aria-labelledby="account-profile">
      <h2 id="account-profile" className="text-sm font-semibold text-heading mb-4">{t('users.profile')}</h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm mb-4">
        <dt className="text-muted">{t('users.name')}</dt>
        <dd className="text-heading">{user.name}</dd>
        <dt className="text-muted">{t('users.groups')}</dt>
        <dd><ChipList items={user.groups} max={8} chipClassName={CHIP} title={t('users.groupsOf', { name: user.name })} empty="–" /></dd>
        <dt className="text-muted">{t('users.memberSince')}</dt>
        <dd className="text-text">{formatDate(user.createdAt, { dateStyle: 'medium' })}</dd>
        {user.lastLoginAt !== undefined && (
          <>
            <dt className="text-muted">{t('users.lastSignIn')}</dt>
            <dd className="text-text" title={formatDate(user.lastLoginAt)}>{formatRelative(user.lastLoginAt)}</dd>
          </>
        )}
      </dl>
      {session.usersReadOnly ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 text-sm">
          <dt className="text-muted">{t('users.email')}</dt>
          <dd className="text-text break-all">{user.email || '–'}</dd>
        </dl>
      ) : (
        <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="space-y-3">
          {form.submitError && <div role="alert" className={ERROR}>{form.submitError}</div>}
          <FormField form={form} name="email" label={t('users.email')}>
            {p => <input {...p} type="email" className={INPUT} autoComplete="email" />}
          </FormField>
          <SubmitButton form={form} labels={{ email: t('users.email') }} savingLabel={t('users.saving')} disabled={form.values.email.trim() === user.email}>
            {t('users.save')}
          </SubmitButton>
        </form>
      )}
    </section>
  );
}

function Password({ session, authMode, hasPassword, refreshIdentity }: { session: CurrentSession; authMode: 'password' | 'external'; hasPassword: boolean; refreshIdentity: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const form = useForm({
    initial: { current: '', next: '', confirm: '' },
    rules: {
      current: hasPassword ? required() : [],
      next: [
        required(),
        ...(hasPassword ? [custom<string, { current: string }>((value, values) => (value === values.current ? t('users.sameAsCurrent') : null))] : []),
      ],
      confirm: [required(), custom<string, { next: string }>((value, values) => (value !== values.next ? t('users.passwordsDiffer') : null))],
    },
  });

  if (!canChangePassword(authMode, session.usersReadOnly)) {
    return (
      <section className={CARD} aria-labelledby="account-password">
        <h2 id="account-password" className="text-sm font-semibold text-heading mb-2">{t('users.password')}</h2>
        <p className={NOTICE}>{authMode === 'external' ? t('users.passwordExternal') : t('users.passwordManagedByHost')}</p>
      </section>
    );
  }

  async function submit(v: typeof form.values) {
    await changeOwnPassword(api, session.user.id, hasPassword ? v.current : undefined, v.next);
    form.reset();
    notify(t(hasPassword ? 'users.passwordChanged' : 'users.passwordWasSet'), 'success');
    if (!hasPassword) refreshIdentity();
  }

  return (
    <section className={CARD} aria-labelledby="account-password">
      <h2 id="account-password" className="text-sm font-semibold text-heading mb-1">{t(hasPassword ? 'users.changePassword' : 'users.setOwnPassword')}</h2>
      <p className="text-xs text-subtle mb-4">{t(hasPassword ? 'users.changePasswordHint' : 'users.setOwnPasswordHint')}</p>
      <form id={form.formId} onSubmit={form.handleSubmit(submit)} noValidate className="space-y-3">
        {form.submitError && <div role="alert" className={ERROR}>{form.submitError}</div>}
        {hasPassword && (
          <FormField form={form} name="current" label={t('users.currentPassword')}>
            {p => <input {...p} type="password" autoComplete="current-password" className={INPUT} />}
          </FormField>
        )}
        <FormField form={form} name="next" label={t('users.newPassword')}>
          {p => <input {...p} type="password" autoComplete="new-password" className={INPUT} />}
        </FormField>
        <FormField form={form} name="confirm" label={t('users.confirmPassword')}>
          {p => <input {...p} type="password" autoComplete="new-password" className={INPUT} />}
        </FormField>
        <SubmitButton form={form} labels={{ current: t('users.currentPassword'), next: t('users.newPassword'), confirm: t('users.confirmPassword') }} savingLabel={t('users.saving')}>
          {t(hasPassword ? 'users.changePassword' : 'users.setOwnPassword')}
        </SubmitButton>
      </form>
    </section>
  );
}

function Permissions({ session }: { session: CurrentSession }) {
  const { t } = useI18n();
  // The server's list of what this user holds, with descriptions; servers without it: the session's names
  const { entries, available } = usePermissionCatalog();
  const held = available ? entries : null;

  const everything = session.permissions.includes('*');
  return (
    <section className={`${CARD} lg:col-span-2`} aria-labelledby="account-permissions">
      <h2 id="account-permissions" className="text-sm font-semibold text-heading mb-1">{t('users.yourPermissions')}</h2>
      <p className="text-xs text-subtle mb-4">{t('users.yourPermissionsHint')}</p>
      {everything && <p className={`${NOTICE} mb-4`}>{t('users.allPermissions')}</p>}
      {held && held.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {groupPermissions(held).map(({ group, entries }) => (
            <div key={group}>
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted mb-1.5">{group}</h3>
              <ul className="space-y-1">
                {entries.map(entry => (
                  <li key={entry.name} className="text-sm">
                    <span className="font-mono text-xs text-text">{entry.name}</span>
                    <span className="block text-[11px] text-subtle">{entry.description}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : !everything && (
        <span className="flex flex-wrap gap-1">
          {session.permissions.length ? session.permissions.map(p => <span key={p} className={CHIP}>{p}</span>) : <span className="text-xs text-subtle">{t('users.noPermissions')}</span>}
        </span>
      )}
    </section>
  );
}
