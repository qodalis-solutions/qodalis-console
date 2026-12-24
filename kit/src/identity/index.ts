// The Identity plugin's shared pieces: sign-in with a provider (GitHub, Google, …) in the sign-in page, the account
// page and the users page.
export { default as identityMessages } from './messages';
export { ProviderIcon, KNOWN_PROVIDER_ICONS } from './ProviderIcon';
export {
  IDENTITY_API,
  IDENTITY_PARAMS,
  identityErrorKey,
  identityStartHref,
  isSafeReturnTo,
  providerTitle,
  readIdentityResult,
  withoutIdentityParams,
} from './identity';
export type { IdentityLink, IdentityLinks, IdentityProvider, IdentityProviders, IdentityResult } from './identity';
