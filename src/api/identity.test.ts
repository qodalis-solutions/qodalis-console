import { describe, expect, it } from 'vitest';
import { consoleReturnTo } from './identity';

describe('consoleReturnTo', () => {
  it('puts the router path behind the Console base', () => {
    expect(consoleReturnTo('/x/users?tab=groups', '/qcli/admin/')).toBe('/qcli/admin/x/users?tab=groups');
    expect(consoleReturnTo('/', '/')).toBe('/');
    expect(consoleReturnTo('/x/jobs', '/qcli/admin')).toBe('/qcli/admin/x/jobs');
  });

  it('leaves out anything that is not a root-relative path, and the sign-in page itself', () => {
    for (const bad of ['//evil.example', 'https://evil.example', '/\\evil', undefined, 5, '/login', '/login?x=1']) {
      expect(consoleReturnTo(bad, '/qcli/admin/')).toBeUndefined();
    }
  });
});
