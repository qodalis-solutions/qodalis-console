import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../i18n';
import AppLogo from '../../components/AppLogo';
import { useAppName } from '../../hooks/useAppName';
import { currentConsoleUrl, markSigningIn, newHandoffNonce, signInHref, signInLabel, withHandoff } from '../../api/signIn';
import { changeOwnPassword, serverMessage } from '../../api/auth';
import { consoleReturnTo, fetchIdentityProviders, wantedPage } from '../../api/identity';
import {
  FormField, ProviderIcon, Spinner, SubmitButton, identityErrorKey, identityStartHref, providerTitle, readIdentityResult, useForm, withoutIdentityParams,
  type IdentityProviders, type IdentityResult, type Rule,
} from '@qodalis/console-kit';

/** Filled in, exactly as typed (a password of spaces counts). */
const filled = (): Rule<string> => value => (value ? null : { key: 'formRequired' });
const FIELD = '[&>label]:text-sm';

export default function LoginPage() {
  const { user, loading, authMode } = useAuth();
  const { t } = useI18n();
  const location = useLocation();

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-muted"><Spinner size={20} label={t('common.loading')} /></div>;
  }
  if (user) return <Navigate to={wantedPage(location.state)} replace />;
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
  const [nonce] = useState(newHandoffNonce);
  const navigate = useNavigate();
  const wanted = wantedPage(useLocation().state);
  const { t } = useI18n();
  const [checking, setChecking] = useState(false);
  const [stillSignedOut, setStillSignedOut] = useState(false);

  const handleRetry = async () => {
    setChecking(true);
    setStillSignedOut(false);
    try {
      if (await retry()) navigate(wanted);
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
          href={signInHref(signInUrl, withHandoff(currentConsoleUrl(), nonce))}
          onClick={() => markSigningIn(nonce)}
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

/** The identity error the server put in the address (`?identityError=<code>&provider=<id>`), read once. */
function useIdentityError(): IdentityResult | null {
  const [result] = useState(() => {
    const read = readIdentityResult(new URLSearchParams(window.location.search));
    return read?.error ? read : null;
  });
  // Said once: the address bar goes back to a clean one (other parameters and the fragment stay)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const clean = withoutIdentityParams(params);
    if (clean.toString() === params.toString()) return;
    const { pathname, hash } = window.location;
    window.history.replaceState(window.history.state, '', `${pathname}${clean.toString() ? `?${clean}` : ''}${hash}`);
  }, []);
  return result;
}

function PasswordSignIn() {
  // undefined while the server is asked; no providers (older server, no Identity plugin): the page as it always was
  const [identity, setIdentity] = useState<IdentityProviders | undefined>();
  const failure = useIdentityError();
  const [nonce] = useState(newHandoffNonce);
  const location = useLocation();
  const [mustChange, setMustChange] = useState<{ username: string; password: string } | null>(null);
  const { t } = useI18n();

  useEffect(() => {
    let active = true;
    fetchIdentityProviders().then(found => { if (active) setIdentity(found); });
    return () => { active = false; };
  }, []);

  if (mustChange) return <NewPasswordStep username={mustChange.username} currentPassword={mustChange.password} />;

  if (!identity) {
    return <Card><div className="flex justify-center py-6 text-muted"><Spinner size={20} label={t('common.loading')} /></div></Card>;
  }

  const providers = identity.providers;
  const message = failure && (
    <div role="alert" className="mb-4 p-3 rounded-lg bg-error/10 border border-error/20 text-error text-sm">
      {t(identityErrorKey(failure.error ?? ''), { provider: providerTitle(failure.provider, providers) ?? t('identity.thisProvider') })}
    </div>
  );

  if (providers.length === 0) {
    return <Card>{message}<PasswordForm onMustChange={(username, password) => setMustChange({ username, password })} /></Card>;
  }

  const returnTo = withHandoff(consoleReturnTo((location.state as { from?: unknown } | null)?.from) ?? import.meta.env.BASE_URL, nonce);
  return (
    <Card>
      {message}
      <div className="space-y-2">
        {providers.map(p => (
          <a
            key={p.id}
            href={identityStartHref(p.id, { returnTo })}
            onClick={() => markSigningIn(nonce)}
            className="flex w-full items-center justify-center gap-2.5 py-2.5 rounded-lg border border-border bg-control hover:bg-control-hover text-heading font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ProviderIcon name={p.icon ?? p.id} />
            {t('identity.continueWith', { provider: p.title })}
          </a>
        ))}
      </div>
      {identity.signUp && <p className="mt-3 text-center text-xs text-muted">{t('identity.signUpHint')}</p>}
      <PasswordOption password={identity.password} onMustChange={(username, password) => setMustChange({ username, password })} />
    </Card>
  );
}

/**
 * Under the provider buttons: the password form after a divider; when the server turned the password form off, only a
 * small link that reveals it (administrators keep a way in).
 */
function PasswordOption({ password, onMustChange }: { password: boolean; onMustChange: (username: string, password: string) => void }) {
  const [revealed, setRevealed] = useState(false);
  const { t } = useI18n();
  if (!password && !revealed) {
    return (
      <div className="mt-6 text-center">
        <button type="button" onClick={() => setRevealed(true)} className="text-xs text-muted underline underline-offset-2 hover:text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded">
          {t('identity.passwordInstead')}
        </button>
      </div>
    );
  }
  return (
    <>
      <div className="flex items-center gap-3 my-6 text-xs text-subtle" role="separator">
        <span className="flex-1 h-px bg-border" />
        <span>{t('identity.orPassword')}</span>
        <span className="flex-1 h-px bg-border" />
      </div>
      <PasswordForm onMustChange={onMustChange} autoFocus={false} />
    </>
  );
}

function PasswordForm({ onMustChange, autoFocus = true }: { onMustChange: (username: string, password: string) => void; autoFocus?: boolean }) {
  const form = useForm({
    initial: { username: '', password: '' },
    rules: { username: filled(), password: filled() },
  });
  const [error, setError] = useState('');
  const { login } = useAuth();
  const navigate = useNavigate();
  const wanted = wantedPage(useLocation().state);
  const { t } = useI18n();

  const save = async ({ username, password }: { username: string; password: string }) => {
    setError('');
    try {
      const { passwordChangeRequired } = await login(username, password);
      if (passwordChangeRequired) onMustChange(username, password);
      else navigate(wanted);
    } catch {
      setError(t('login.invalidCredentials'));
    }
  };

  return (
    <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate>
      {error && (
        <div className="mb-4 p-3 rounded-lg bg-error/10 border border-error/20 text-error text-sm">
          {error}
        </div>
      )}

      <FormField form={form} name="username" label={t('login.username')} className={`mb-4 ${FIELD}`}>
        {p => <input {...p} type="text" className={INPUT} placeholder="root" autoFocus={autoFocus} />}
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
  );
}

/**
 * The password an administrator set (or the default one) must be changed before anything else: the new password,
 * twice, then the Console. The server checks its rules (length) and answers with the reason.
 */
function NewPasswordStep({ username, currentPassword }: { username: string; currentPassword: string }) {
  const { retry } = useAuth();
  const navigate = useNavigate();
  const wanted = wantedPage(useLocation().state);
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
      if (await retry()) navigate(wanted);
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
