import { describe, expect, it } from 'vitest';
import { shortSource } from './sourceNames';

describe('shortSource', () => {
  it('shortens a Node package', () => {
    expect(shortSource('@qodalis/cli-server-plugin-users')).toBe('users');
    expect(shortSource('@qodalis/cli-server-plugin-data-explorer')).toBe('data-explorer');
  });
  it('shortens a .NET assembly', () => {
    expect(shortSource('Qodalis.Cli.Plugin.Reports')).toBe('reports');
    expect(shortSource('Qodalis.Cli.Plugin.DataExplorer')).toBe('data-explorer');
    expect(shortSource('Qodalis.Cli.Plugin.IdentityGithub')).toBe('identity-github');
  });
  it('shortens a Python module', () => {
    expect(shortSource('qodalis_cli_users')).toBe('users');
    expect(shortSource('qodalis_cli_plugin_data_explorer')).toBe('data-explorer');
  });
  it('keeps short ids and unknown names as they are', () => {
    for (const name of ['flows', 'core', 'cache', 'acme-billing', '@acme/billing', 'Acme.Billing']) expect(shortSource(name)).toBe(name);
    expect(shortSource(undefined)).toBe('');
  });
});
