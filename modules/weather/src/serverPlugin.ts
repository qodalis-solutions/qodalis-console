import type { ServerPluginRequirement } from '@qodalis/console-kit';

/**
 * The server plugin serving this page's API (as `qodalis.serverPackages` of package.json, which the plugin store
 * reads): the page says when it is not installed on the server.
 */
export const SERVER_PLUGIN: ServerPluginRequirement = {
  id: 'weather',
  title: 'Weather',
  packages: { node: '@qodalis/cli-server-plugin-weather', python: 'qodalis-cli-server-plugin-weather', dotnet: 'Qodalis.Cli.Plugin.Weather' },
  api: '/api/v1/qcli/weather/current',
};
