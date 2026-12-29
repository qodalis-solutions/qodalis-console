import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'docker',
  title: 'Docker',
  packages: { node: '@qodalis/server-plugin-docker', python: 'qodalis-server-plugin-docker', dotnet: 'Qodalis.Server.Plugin.Docker' },
  api: '/api/v1/qd/docker/hosts',
};
