import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'tasks',
  title: 'Tasks',
  packages: { node: '@qodalis/cli-server-plugin-tasks', python: 'qodalis-cli-server-plugin-tasks', dotnet: 'Qodalis.Cli.Plugin.Tasks' },
  api: '/api/v1/qcli/tasks/projects',
};
