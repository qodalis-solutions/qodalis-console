import { describe, expect, it } from 'vitest';
import { filenameOf } from './secretsExport';

describe('filenameOf', () => {
  it.each([
    ['attachment; filename="secrets-2026-12-28.qcli"', 'secrets-2026-12-28.qcli'],
    ['attachment; filename=secrets.qcli', 'secrets.qcli'],
    ["attachment; filename*=UTF-8''s%C3%A9crets.qcli", 'sécrets.qcli'],
    ['attachment; filename="../../etc/passwd"', '.._.._etc_passwd'],
  ])('reads %s', (header, name) => expect(filenameOf(header)).toBe(name));

  it('is undefined without a name', () => {
    expect(filenameOf(null)).toBeUndefined();
    expect(filenameOf('attachment')).toBeUndefined();
  });
});
