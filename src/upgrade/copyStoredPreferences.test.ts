// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { PREFERENCE_KEYS, PREFERENCE_PREFIXES, copyStoredPreferences } from './copyStoredPreferences';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('copyStoredPreferences', () => {
  it.each(PREFERENCE_KEYS)('%s is copied to %s and the old key removed', (from, to) => {
    localStorage.setItem(from, 'value');
    copyStoredPreferences();
    expect(localStorage.getItem(to)).toBe('value');
    expect(localStorage.getItem(from)).toBeNull();
  });

  it.each(PREFERENCE_PREFIXES)('keys under %s keep their suffix under %s', (from, to) => {
    localStorage.setItem(`${from}u1`, '["a"]');
    copyStoredPreferences();
    expect(localStorage.getItem(`${to}u1`)).toBe('["a"]');
    expect(localStorage.getItem(`${from}u1`)).toBeNull();
  });

  it('a new key already present is kept, and the old one is removed', () => {
    localStorage.setItem('qcli_admin_locale', 'de');
    localStorage.setItem('qd_admin_locale', 'fr');
    copyStoredPreferences();
    expect(localStorage.getItem('qd_admin_locale')).toBe('fr');
    expect(localStorage.getItem('qcli_admin_locale')).toBeNull();
  });

  it('the session is not copied: the old token is removed and no new one is set', () => {
    localStorage.setItem('qcli_admin_token', 'secret');
    copyStoredPreferences();
    expect(localStorage.getItem('qcli_admin_token')).toBeNull();
    expect(localStorage.getItem('qd_admin_token')).toBeNull();
  });

  it('the sign-in handoff marker is dropped, not copied', () => {
    sessionStorage.setItem('qcli-console-signing-in', 'nonce');
    copyStoredPreferences();
    expect(sessionStorage.getItem('qcli-console-signing-in')).toBeNull();
    expect(sessionStorage.getItem('qd-console-signing-in')).toBeNull();
  });

  it('unrelated keys, and keys under qodalis-console.*, are left alone', () => {
    localStorage.setItem('qodalis-console.x', '1');
    localStorage.setItem('other', '2');
    copyStoredPreferences();
    expect(localStorage.getItem('qodalis-console.x')).toBe('1');
    expect(localStorage.getItem('other')).toBe('2');
  });

  it('a second run changes nothing', () => {
    localStorage.setItem('qcli_admin_locale', 'de');
    copyStoredPreferences();
    const snapshot = JSON.stringify({ ...localStorage });
    copyStoredPreferences();
    expect(JSON.stringify({ ...localStorage })).toBe(snapshot);
  });

  it('blocked storage does not throw', () => {
    const broken = { get length(): number { throw new Error('blocked'); }, getItem() { throw new Error('blocked'); } } as unknown as Storage;
    expect(() => copyStoredPreferences(broken, broken)).not.toThrow();
  });
});
