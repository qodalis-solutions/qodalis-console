import { useState, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../i18n';
import AppLogo from '../../components/AppLogo';
import { useAppName } from '../../hooks/useAppName';
import { signInHref, signInLabel } from '../../api/signIn';
import { changeOwnPassword, serverMessage } from '../../api/auth';
import { FormField, Spinner, SubmitButton, useForm, type Rule } from '@qodalis/console-kit';

/** Filled in, exactly as typed (a password of spaces counts). */
const filled = (): Rule<string> => value => (value ? null : { key: 'formRequired' });
const FIELD = '[&>label]:text-sm';

export default function LoginPage() {
  const { user, loading, authMode } = useAuth();
  const { t } = useI18n();

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-muted"><Spinner size={20} label={t('common.loading')} /></div>;
  }
  if (user) return <Navigate to="/" replace />;
  // The host application signs users in: never show (or advertise) the password form.
  return authMode.mode === 'external' ? <ExternalSignIn signInUrl={authMode.signInUrl} /> : <PasswordSignIn />;
}

function Card({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const appName = useAppName();
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="w-full max-w-sm bg-surface border border-border rounded-xl p-8 backdrop-blur-sm">
        <div className="flex items-center gap-3 mb-8">
          <AppLogo size={40} />
          <div>
            <h1 className="text-xl font-bold text-heading">{appName}</h1>
            <p className="text-xs text-muted">{t('login.subtitle')}</p>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

/** External mode: the host application's sign-in, then Retry (or the host's `#token=` handoff). */
function ExternalSignIn({ signInUrl }: { signInUrl: string | null }) {
  const { retry } = useAuth();
  const navigate = useNavigate();
  const { t } = useI18n();
  const [checking, setChecking] = useState(false);
  const [stillSignedOut, setStillSignedOut] = useState(false);

  const handleRetry = async () => {
    setChecking(true);
    setStillSignedOut(false);
    try {
      if (await retry()) navigate('/');
      else setStillSignedOut(true);
    } finally {
      setChecking(false);
    }
  };

  return (
    <Card>
      <p className="text-sm text-muted mb-4">{t('login.externalHint')}</p>

      {stillSignedOut && (
        <div role="alert" className="mb-4 p-3 rounded-lg bg-error/10 border border-error/20 text-error text-sm">
          {t('login.stillSignedOut')}
        </div>
      )}

      {signInUrl ? (
        <a
          href={signInHref(signInUrl)}
          className="block w-full mb-3 py-2.5 rounded-lg bg-primary hover:bg-primary-hover text-on-primary font-medium text-center break-all transition-colors"
        >
          {t('login.signInAt', { url: signInLabel(signInUrl) })}
        </a>
      ) : (
        <p className="mb-4 p-3 rounded-lg bg-control border border-border text-sm text-text">
          {t('login.signInThroughHost')}
        </p>
      )}

      <button
        type="button"
        onClick={handleRetry}
        disabled={checking}
        className="w-full py-2.5 rounded-lg border border-border text-text hover:bg-control font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {checking ? t('login.checking') : t('login.retry')}
      </button>
    </Card>
  );
}

const INPUT = 'w-full px-3 py-2 rounded-lg bg-control border border-border text-heading placeholder-subtle focus:outline-none focus:border-primary aria-[invalid=true]:border-error/60';
const SUBMIT = 'w-full py-2.5 rounded-lg bg-primary hover:bg-primary-hover text-on-primary font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

function PasswordSignIn() {
  const form = useForm({
    initial: { username: '', password: '' },
    rules: { username: filled(), password: filled() },
  });
  const [error, setError] = useState('');
  // Signed in with a password that must be changed first: the new password step
  const [mustChange, setMustChange] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const { t } = useI18n();

  const save = async ({ username, password }: { username: string; password: string }) => {
    setError('');
    try {
      const { passwordChangeRequired } = await login(username, password);
      if (passwordChangeRequired) setMustChange(true);
      else navigate('/');
    } catch {
      setError(t('login.invalidCredentials'));
    }
  };

  if (mustChange) return <NewPasswordStep username={form.values.username} currentPassword={form.values.password} />;

  return (
    <Card>
      <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate>
        {error && (
          <div className="mb-4 p-3 rounded-lg bg-error/10 border border-error/20 text-error text-sm">
            {error}
          </div>
        )}

        <FormField form={form} name="username" label={t('login.username')} className={`mb-4 ${FIELD}`}>
          {p => <input {...p} type="text" className={INPUT} placeholder="root" autoFocus />}
        </FormField>

        <FormField form={form} name="password" label={t('login.password')} className={`mb-6 ${FIELD}`}>
          {p => <input {...p} type="password" className={INPUT} placeholder="••••••••" />}
        </FormField>

        <SubmitButton
          form={form}
          labels={{ username: t('login.username'), password: t('login.password') }}
          savingLabel={t('login.signingIn')}
          className={SUBMIT}
        >
          {t('login.signIn')}
        </SubmitButton>
      </form>
    </Card>
  );
}

/**
 * The password an administrator set (or the default one) must be changed before anything else: the new password,
 * twice, then the Console. The server checks its rules (length) and answers with the reason.
 */
function NewPasswordStep({ username, currentPassword }: { username: string; currentPassword: string }) {
  const { retry } = useAuth();
  const navigate = useNavigate();
  const { t } = useI18n();
  const form = useForm({
    initial: { next: '', confirm: '' },
    rules: {
      next: [filled(), value => (value === currentPassword ? t('login.sameAsCurrent') : null)],
      confirm: [filled(), (value, values) => (value !== values.next ? t('login.passwordsDiffer') : null)],
    },
  });
  const [error, setError] = useState('');

  const save = async ({ next }: { next: string; confirm: string }) => {
    setError('');
    try {
      await changeOwnPassword(username, currentPassword, next);
      if (await retry()) navigate('/');
      else setError(t('login.signInAgain'));
    } catch (err) {
      setError(t('login.passwordChangeFailed', { message: serverMessage(err) }));
    }
  };

  return (
    <Card>
      <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate>
        <h2 className="text-sm font-semibold text-heading mb-1">{t('login.newPasswordTitle')}</h2>
        <p className="text-sm text-muted mb-4">{t('login.newPasswordHint', { username })}</p>
        {error && (
          <div role="alert" className="mb-4 p-3 rounded-lg bg-error/10 border border-error/20 text-error text-sm">
            {error}
          </div>
        )}

        <FormField form={form} name="next" label={t('login.newPassword')} className={`mb-4 ${FIELD}`}>
          {p => <input {...p} type="password" autoComplete="new-password" className={INPUT} autoFocus />}
        </FormField>

        <FormField form={form} name="confirm" label={t('login.confirmPassword')} className={`mb-6 ${FIELD}`}>
          {p => <input {...p} type="password" autoComplete="new-password" className={INPUT} />}
        </FormField>

        <SubmitButton
          form={form}
          labels={{ next: t('login.newPassword'), confirm: t('login.confirmPassword') }}
          savingLabel={t('login.settingPassword')}
          className={SUBMIT}
        >
          {t('login.setPassword')}
        </SubmitButton>
      </form>
    </Card>
  );
}
