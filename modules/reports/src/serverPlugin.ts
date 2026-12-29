import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'reports',
  title: 'Reports',
  packages: { node: '@qodalis/server-plugin-reports', python: 'qodalis-server-plugin-reports', dotnet: 'Qodalis.Server.Plugin.Reports' },
  api: '/api/v1/qd/reports/categories',
};
