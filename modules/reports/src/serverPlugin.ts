import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'reports',
  title: 'Reports',
  packages: { node: '@qodalis/cli-server-plugin-reports', python: 'qodalis-cli-server-plugin-reports', dotnet: 'Qodalis.Cli.Plugin.Reports' },
  api: '/api/v1/qcli/reports/categories',
};
