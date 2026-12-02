import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the marketplace reads):
 * the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'users',
  title: 'Users',
  packages: { node: '@qodalis/cli-server-plugin-users', python: 'qodalis-cli-server-plugin-users', dotnet: 'Qodalis.Cli.Plugin.Users' },
  api: '/api/v1/qcli/tokens',
};
