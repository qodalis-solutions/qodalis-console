import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'messaging',
  title: 'Messaging',
  packages: { node: '@qodalis/server-plugin-messaging', python: 'qodalis-server-plugin-messaging', dotnet: 'Qodalis.Server.Plugin.Messaging' },
  api: '/api/v1/qd/messaging/stats',
};
