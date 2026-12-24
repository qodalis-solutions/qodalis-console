import { useEffect, useRef, useState } from 'react';
import {
  ApiError, ConfirmDialog, ProviderIcon, IDENTITY_PARAMS, identityErrorKey, identityStartHref, providerTitle, readIdentityResult, useApi, useAsync, useConsole, useQueryParams, withoutIdentityParams,
  type IdentityLink, type IdentityLinks, type IdentityProvider, type IdentityResult,
} from '@qodalis/console-kit';
import { confirmLink, createLinkIntent, errorMessage, getIdentityLinks, isLastSignInMethod, unlinkOwn } from './api';
import { useI18n } from './i18n';
import { goTo, thisPage } from './redirect';
import { BUTTON, CARD, ERROR, NOTICE } from './ui';

/** The identity links as the account page loads them (shared with the password form, which depends on `hasPassword`). */
export type IdentityState = ReturnType<typeof useIdentityLinks>;

/** `GET /identity/links`: `data` is null while loading and when the server has no Identity plugin. */
export function useIdentityLinks() {
  const api = useApi();
  return useAsync(() => getIdentityLinks(api), [api]);
}

/** The message key of a failed confirmation (`POST /links/confirm`) by the `code` of the answer's body. */
function confirmFailureKey(err: unknown): string {
  const code = err instanceof ApiError ? (err.body as { code?: string } | undefined)?.code : undefined;
  switch (code) {
    case 'invalid_code': return 'identity.errInvalidCode';
    case 'forbidden': return 'identity.errForbidden';
    case 'already_linked':
    case 'provider_already_linked':
    case 'rate_limited': return identityErrorKey(code);
    default: return 'identity.errConfirmFailed';
  }
}

/** What the callback told (see `useIdentityCallback`). */
export interface IdentityCallback {
  result: IdentityResult | null;
}

/**
 * Called by the account page itself, before it waits for any data: reads what the callback said, cleans the callback parameters from the address at once, so they do not linger when a
 * fetch fails, and hands the result to the card.
 */
export function useIdentityCallback(): IdentityCallback {
  const [params, setParams] = useQueryParams();
  // Read once: the address is cleaned right after, and the page stays mounted (the Console does not mount a plugin page again for a change of its query)
  const [result] = useState(() => readIdentityResult(params));
  // Cleaned whenever the address has the parameters (also a later callback on the same page)
  const dirty = IDENTITY_PARAMS.some(name => params.has(name));
  useEffect(() => {
    if (dirty) setParams(prev => withoutIdentityParams(prev));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty]);
  return { result };
}

/**
 * The account page's "Sign-in methods" card (Identity plugin): the password (set or not) and a row per provider, linked
 * (who, last used, Unlink) or not (Link). The last way to sign in cannot be unlinked. Not shown when the server has no
 * Identity plugin. Also where a person lands after the provider round trip: the server adds `?identity=confirm&provider=…
 * &code=…` (a link is only added when this signed-in Console confirms it) or `?identityError=…`. Both are taken out of
 * the address first, so a reload cannot repeat them; then the code is posted and the result told.
 */
export default function SignInMethods({ identity, callback }: { identity: IdentityState; callback: IdentityCallback }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { data, loading, error, refresh } = identity;
  const { result } = callback;
  const [failure, setFailure] = useState<{ key: string; provider?: string } | null>(() =>
    result?.error ? { key: identityErrorKey(result.error), provider: result.provider } : null);
  const [confirming, setConfirming] = useState(Boolean(result?.confirm));
  // Also shown in the card, where the person is looking (the Console's toast is brief)
  const [linkedTitle, setLinkedTitle] = useState<string | null>(null);
  const started = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // Confirm a link once the providers (their titles) are known
  useEffect(() => {
    if (!result?.confirm || started.current || loading) return;
    started.current = true;
    if (!data) return;
    const title = providerTitle(result.provider, data.providers) ?? t('identity.thisProvider');
    confirmLink(api, result.confirm).then(
      () => { notify(t('identity.linked', { provider: title }), 'success'); return { ok: true } as const; },
      err => ({ ok: false, key: confirmFailureKey(err) }) as const,
    ).then(done => {
      if (!mounted.current) return;
      if (done.ok) { setLinkedTitle(title); refresh(); } else setFailure({ key: done.key, provider: result.provider });
      setConfirming(false);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, data]);

  if (!data) {
    return error ? <div role="alert" className={`${ERROR} lg:col-span-2`}>{t('identity.loadFailed', { message: error })}</div> : null;
  }
  const providerName = (id?: string) => providerTitle(id, data.providers) ?? t('identity.thisProvider');

  return (
    <section className={`${CARD} lg:col-span-2`} aria-labelledby="account-methods">
      <h2 id="account-methods" className="text-sm font-semibold text-heading mb-1">{t('identity.methodsTitle')}</h2>
      <p className="text-xs text-subtle mb-4">{t('identity.methodsHint')}</p>
      {confirming && <div role="status" className={`${NOTICE} mb-4`}>{t('identity.linking', { provider: providerName(result?.provider) })}</div>}
      {linkedTitle && <div role="status" className={`${NOTICE} mb-4`}>{t('identity.linked', { provider: linkedTitle })}</div>}
      {failure && (
        <div role="alert" className={`${ERROR} mb-4`}>
          {t(failure.key as 'identity.errFallback', { provider: providerName(failure.provider) })}
        </div>
      )}
      <Methods data={data} onChanged={refresh} />
    </section>
  );
}

const ROW = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0';

function Methods({ data, onChanged }: { data: IdentityLinks; onChanged: () => void }) {
  const { t, formatRelative, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const [unlinking, setUnlinking] = useState<IdentityLink | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // The linked accounts, then the offered providers that are not linked yet (a link of a provider the server no
  // longer offers is still shown, so it can be removed)
  const rows: { provider: IdentityProvider; link?: IdentityLink }[] = [
    ...data.links.map(link => ({ provider: data.providers.find(p => p.id === link.provider) ?? { id: link.provider, title: link.title ?? link.provider, icon: link.icon }, link })),
    ...data.providers.filter(p => !data.links.some(l => l.provider === p.id)).map(provider => ({ provider })),
  ];
  const lastMethod = !data.hasPassword && data.links.length <= 1;

  async function startLink(provider: IdentityProvider) {
    setProblem(null);
    setLinking(provider.id);
    try {
      const { intent } = await createLinkIntent(api, provider.id);
      goTo(identityStartHref(provider.id, { intent, returnTo: thisPage() }));
    } catch (err) {
      setLinking(null);
      setProblem(t('identity.linkFailed', { provider: provider.title, message: errorMessage(err) }));
    }
  }

  async function confirmUnlink() {
    if (!unlinking) return;
    try {
      await unlinkOwn(api, unlinking.provider);
    } catch (err) {
      if (isLastSignInMethod(err)) throw Object.assign(new Error(t('identity.lastMethod')), { cause: err });
      throw Object.assign(new Error(t('identity.unlinkFailed', { message: err instanceof ApiError ? errorMessage(err) : String(err) })), { cause: err });
    }
    notify(t('identity.unlinked', { provider: providerTitle(unlinking.provider, data.providers) ?? unlinking.title ?? unlinking.provider }), 'success');
    setUnlinking(null);
    onChanged();
  }

  const unlinkingTitle = unlinking ? (data.providers.find(p => p.id === unlinking.provider)?.title ?? unlinking.title ?? unlinking.provider) : '';

  return (
    <>
      {problem && <div role="alert" className={`${ERROR} mb-4`}>{problem}</div>}
      <ul className="divide-y divide-border">
        <li className={ROW}>
          <span className="text-sm text-heading">{t('identity.passwordRow')}</span>
          <span className="text-sm text-muted">{data.hasPassword ? t('identity.passwordSet') : t('identity.passwordNotSet')}</span>
        </li>
        {rows.map(({ provider, link }) => {
          const hintId = `unlink-hint-${provider.id}`;
          return (
            <li key={provider.id} className={ROW}>
              <span className="flex items-center gap-2.5 min-w-0 text-sm">
                <ProviderIcon name={provider.icon ?? provider.id} className="shrink-0 text-heading" />
                {link ? (
                  <span className="min-w-0 break-words text-text">
                    <span className="text-heading">{provider.title}</span>
                    {link.login && <> · <span>{link.login}</span></>}
                    {' · '}
                    <span className="text-muted" title={link.lastUsedAt ? formatDate(link.lastUsedAt) : undefined}>
                      {link.lastUsedAt ? t('identity.lastUsed', { when: formatRelative(link.lastUsedAt) }) : t('identity.neverUsed')}
                    </span>
                  </span>
                ) : (
                  <span className="text-heading">{provider.title} <span className="text-muted">· {t('identity.notLinked')}</span></span>
                )}
              </span>
              {link ? (
                <span className="flex flex-col items-end gap-1">
                  <button
                    type="button"
                    className={BUTTON}
                    disabled={lastMethod}
                    aria-label={t('identity.unlinkNamed', { provider: provider.title })}
                    aria-describedby={lastMethod ? hintId : undefined}
                    title={lastMethod ? t('identity.unlinkLast') : undefined}
                    onClick={() => setUnlinking(link)}
                  >
                    {t('identity.unlink')}
                  </button>
                  {lastMethod && <span id={hintId} className="text-[11px] text-subtle max-w-xs text-right">{t('identity.unlinkLast')}</span>}
                </span>
              ) : (
                <button type="button" className={BUTTON} disabled={linking !== null} onClick={() => startLink(provider)}>
                  {t('identity.link', { provider: provider.title })}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={unlinking !== null}
        tone="danger"
        title={t('identity.unlinkTitle', { provider: unlinkingTitle })}
        message={t('identity.unlinkConfirm', { provider: unlinkingTitle })}
        confirmLabel={t('identity.unlink')}
        busyLabel={t('identity.unlinking')}
        onConfirm={confirmUnlink}
        onCancel={() => setUnlinking(null)}
      />
    </>
  );
}
