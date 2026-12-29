import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the marketplace reads):
 * the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'databases',
  title: 'Databases',
  packages: { node: '@qodalis/server-plugin-databases', python: 'qodalis-server-plugin-databases', dotnet: 'Qodalis.Server.Plugin.Databases' },
  api: '/api/v1/qd/databases',
};
