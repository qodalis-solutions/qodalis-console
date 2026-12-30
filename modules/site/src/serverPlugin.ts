import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'site',
  title: 'Site',
  packages: { node: '@qodalis/server-plugin-site', python: 'qodalis-server-plugin-site', dotnet: 'Qodalis.Server.Plugin.Site' },
  api: '/api/v1/qd/site/stats',
};
