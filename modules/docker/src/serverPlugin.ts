import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'docker',
  title: 'Docker',
  packages: { node: '@qodalis/cli-server-plugin-docker', python: 'qodalis-cli-server-plugin-docker', dotnet: 'Qodalis.Cli.Plugin.Docker' },
  api: '/api/v1/qcli/docker/hosts',
};
