import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this module's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server, and the panel is only registered by a server that has it.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'ai',
  title: 'AI assistant',
  packages: { node: '@qodalis/server-plugin-ai', python: 'qodalis-server-plugin-ai', dotnet: 'Qodalis.Server.Plugin.Ai' },
  api: '/api/v1/qd/ai/status',
};
