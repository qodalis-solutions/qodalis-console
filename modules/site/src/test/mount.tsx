import { cleanup } from '@testing-library/react';
import { fakeConsole, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from '../index';
import { siteServer, type Options, type SiteServer } from './server';

export const ALL = ['site:read', 'site:edit', 'site:publish', 'site:design', 'site:forms', 'site:admin'];
/** Everything, with the permission for themes (install, upload, download, remove, export). */
export const WITH_THEMES = [...ALL, 'site:themes'];

let unmount: (() => void) | undefined;

/** Mounts the Site page at `path` (with its query) against a fake server; `permissions` default to every site permission. */
export async function renderSite(path = '/', options: Options = {}, permissions: string[] = ALL): Promise<{ site: SiteServer; fake: ReturnType<typeof fakeConsole> }> {
  const site = siteServer({ permissions, ...options });
  const fake = fakeConsole('site', { server: site.server, permissions, path });
  unmount = await mountExtension(extension as ConsoleExtension, fake.context);
  return { site, fake };
}

/** Unmounts the page (call in `afterEach`, before RTL's own cleanup). */
export function unmountSite() {
  unmount?.();
  unmount = undefined;
  cleanup();
}
