import { describe, expect, it } from 'vitest';
import { shortSource } from './sourceNames';

describe('shortSource', () => {
  it('shortens a Node package', () => {
    expect(shortSource('@qodalis/server-plugin-users')).toBe('users');
    expect(shortSource('@qodalis/server-plugin-data-explorer')).toBe('data-explorer');
  });
  it('shortens a .NET assembly', () => {
    expect(shortSource('Qodalis.Server.Plugin.Reports')).toBe('reports');
    expect(shortSource('Qodalis.Server.Plugin.DataExplorer')).toBe('data-explorer');
    expect(shortSource('Qodalis.Server.Plugin.IdentityGithub')).toBe('identity-github');
  });
  it('shortens a Python module', () => {
    expect(shortSource('qodalis_server_users')).toBe('users');
    expect(shortSource('qodalis_server_plugin_data_explorer')).toBe('data-explorer');
  });
  it('keeps short ids and unknown names as they are', () => {
    for (const name of ['flows', 'core', 'cache', 'acme-billing', '@acme/billing', 'Acme.Billing']) expect(shortSource(name)).toBe(name);
    expect(shortSource(undefined)).toBe('');
  });
});
