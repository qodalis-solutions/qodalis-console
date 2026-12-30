import type { ExtensionApi } from '@qodalis/console-kit';
import { buildSite } from '@qodalis/site-engine';
import { getBundle, isCode, publishOnServer, uploadBuild, type PublishRequest, type Site, type SiteInfo, type SiteVersion } from './api';

export type PublishStep = 'bundle' | 'build' | 'upload';
export interface PublishOptions {
  /** Called when a step starts (for a progress display). */
  onStep?: (step: PublishStep) => void;
}

/**
 * Publishes the site in the mode the server supports: `server` renders on the server; `client` asks for the bundle,
 * builds it here and uploads the files with the build's own `warnings`. A 409 `stale` (the pages changed in between) repeats the whole run once;
 * a second one and every other error are thrown as they are.
 */
export async function publishSite(
  api: ExtensionApi,
  info: SiteInfo,
  siteId: string,
  request: PublishRequest,
  options: PublishOptions = {},
): Promise<SiteVersion> {
  if (info.render === 'server') return publishOnServer(api, siteId, request);
  const run = async (): Promise<SiteVersion> => {
    options.onStep?.('bundle');
    const { bundle, stamp } = await getBundle(api, siteId, { publish: request.publish, unpublish: request.unpublish });
    options.onStep?.('build');
    const { files, routes, warnings } = buildSite(bundle);
    options.onStep?.('upload');
    return uploadBuild(api, siteId, { stamp, publish: request.publish, unpublish: request.unpublish, note: request.note, files, routes, warnings });
  };
  try {
    return await run();
  } catch (err) {
    if (!isCode(err, 'stale', 409)) throw err;
    return run();
  }
}

/**
 * Whether the site's own settings (menus, theme, header and footer, ...) changed after a version was created: by the revision the version
 * recorded (right after activating an older version too), else, for a version without one, by the times.
 */
export const siteChangedSince = (site: Pick<Site, 'revision' | 'updatedAt'>, version: Pick<SiteVersion, 'siteRevision' | 'createdAt'>): boolean =>
  typeof version.siteRevision === 'number' ? site.revision > version.siteRevision : site.updatedAt > version.createdAt;
