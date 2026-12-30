import type { ExtensionApi } from '@qodalis/console-kit';
import type { PublishRequest, SiteInfo, SiteVersion } from './api';

/** Publishes the site in the mode the server supports (stub: replaced by its implementation; the signature is the contract). */
export async function publishSite(api: ExtensionApi, info: SiteInfo, siteId: string, request: PublishRequest): Promise<SiteVersion> {
  void api; void info; void siteId; void request;
  throw new Error('not implemented');
}
