import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the marketplace reads):
 * the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'data-explorer',
  title: 'Data explorer',
  packages: { node: '@qodalis/server-plugin-data-explorer', python: 'qodalis-server-plugin-data-explorer', dotnet: 'Qodalis.Server' },
  api: '/api/qd/data-explorer/sources',
};
