import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'content',
  title: 'Content',
  packages: { node: '@qodalis/server-plugin-content', python: 'qodalis-server-plugin-content', dotnet: 'Qodalis.Server.Plugin.Content' },
  api: '/api/v1/qd/content/stats',
};
