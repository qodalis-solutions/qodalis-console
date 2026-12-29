/**
 * The short name of an event source for display. Servers name the same official plugin differently: a Node package
 * (`@qodalis/server-plugin-users`), a .NET assembly (`Qodalis.Server.Plugin.Reports`), a Python module
 * (`qodalis_server_users`, `qodalis_server_plugin_data_explorer`); the core and some plugins use a short id (`flows`, `core`).
 * An official plugin shows as its short name (`users`, `reports`, `data-explorer`); anything else as it is.
 */
export function shortSource(name: string | undefined): string {
  if (!name) return '';
  // Node: @qodalis/server-plugin-<name>
  const node = /^@qodalis\/server-plugin-([a-z0-9][a-z0-9-]*)$/.exec(name);
  if (node) return node[1];
  // .NET: Qodalis.Server.Plugin(s).<PascalName>
  const dotnet = /^Qodalis\.Server\.Plugins?\.([A-Za-z][A-Za-z0-9]*)$/.exec(name);
  if (dotnet) return dotnet[1].replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  // Python: qodalis_server_[plugin_]<name_with_underscores>
  const python = /^qodalis_server_(?:plugin_)?([a-z0-9][a-z0-9_]*)$/.exec(name);
  if (python) return python[1].replace(/_/g, '-');
  return name;
}
