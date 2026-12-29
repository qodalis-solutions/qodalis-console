import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'tasks',
  title: 'Tasks',
  packages: { node: '@qodalis/server-plugin-tasks', python: 'qodalis-server-plugin-tasks', dotnet: 'Qodalis.Server.Plugin.Tasks' },
  api: '/api/v1/qd/tasks/projects',
};
