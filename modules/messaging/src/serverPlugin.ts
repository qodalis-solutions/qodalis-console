import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'messaging',
  title: 'Messaging',
  packages: { node: '@qodalis/cli-server-plugin-messaging', python: 'qodalis-cli-server-plugin-messaging', dotnet: 'Qodalis.Cli.Plugin.Messaging' },
  api: '/api/v1/qcli/messaging/stats',
};
