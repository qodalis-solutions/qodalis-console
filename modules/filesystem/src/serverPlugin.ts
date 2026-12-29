import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the marketplace reads):
 * the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'filesystem',
  title: 'Filesystem',
  packages: { node: '@qodalis/server-plugin-filesystem', python: 'qodalis-server-plugin-filesystem', dotnet: 'Qodalis.Server.Plugin.FileSystem' },
  api: '/api/qd/fs/ls',
};
