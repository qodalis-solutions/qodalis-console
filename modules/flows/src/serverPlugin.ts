import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'flows',
  title: 'Flows',
  packages: { node: '@qodalis/server-plugin-flows', python: 'qodalis-server-plugin-flows', dotnet: 'Qodalis.Server.Plugin.Flows' },
  api: '/api/v1/qd/flows/steps',
};
