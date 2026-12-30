import { describe, expect, it } from 'vitest';
import type { ThemeCheck } from './themesApi';
import { canInstall, compareVersions, humanSize, installNeeds, schemeDots, scriptState } from './themesView';

const check = (extra: Partial<ThemeCheck> = {}, version = '1.1.0'): ThemeCheck => ({
  ok: true, manifest: { version } as ThemeCheck['manifest'], errors: [], warnings: [], ...extra,
});

describe('compareVersions', () => {
  it('orders numbers, then pre-releases below their release', () => {
    expect(compareVersions('1.2.0', '1.10.0')).toBe(-1);
    expect(compareVersions('2.0.0', '1.9.9')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0-beta.1', '1.0.0')).toBe(-1);
    expect(compareVersions('not', '1.0.0')).toBe(0);
  });
});

describe('what installing needs', () => {
  it('needs nothing for a new theme', () => {
    expect(installNeeds(check())).toEqual({ replace: false, downgrade: false });
    expect(canInstall(check(), { replace: false, downgrade: false })).toBe(true);
  });
  it('needs the replace tick over an installed id, and the downgrade tick for an older version', () => {
    const newer = check({ replaces: { id: 'a', version: '1.0.0', source: 'upload', usedBy: 2 } });
    expect(installNeeds(newer)).toEqual({ replace: true, downgrade: false });
    expect(canInstall(newer, { replace: false, downgrade: false })).toBe(false);
    expect(canInstall(newer, { replace: true, downgrade: false })).toBe(true);
    const older = check({ replaces: { id: 'a', version: '2.0.0', source: 'upload', usedBy: 0 } });
    expect(installNeeds(older)).toEqual({ replace: true, downgrade: true });
    expect(canInstall(older, { replace: true, downgrade: false })).toBe(false);
    expect(canInstall(older, { replace: true, downgrade: true })).toBe(true);
  });
  it('never installs a package with errors or no check', () => {
    expect(canInstall(null, { replace: true, downgrade: true })).toBe(false);
    expect(canInstall(check({ ok: false, errors: [{ path: 'theme.json', code: 'x', message: 'bad' }] }), { replace: true, downgrade: true })).toBe(false);
  });
});

describe('small helpers', () => {
  it('names how the server treats a theme script', () => {
    expect(scriptState({ hasScripts: false, scriptsActive: false })).toBe('none');
    expect(scriptState({ hasScripts: true, scriptsActive: true })).toBe('run');
    expect(scriptState({ hasScripts: true, scriptsActive: false })).toBe('off');
  });
  it('lists each scheme once and marks the one that is the theme\'s own look; with no such scheme a Default entry stands for it', () => {
    const manifest = { tokens: { colors: { background: '#ffffff', primary: '#0055ff' } }, schemes: [{ id: 'dark', name: 'Dark', tokens: { colors: { background: '#111111' } } }] };
    expect(schemeDots(manifest as never)).toEqual([
      { id: 'default', name: '', background: '#ffffff', primary: '#0055ff', isDefault: true },
      { id: 'dark', name: 'Dark', background: '#111111', primary: '#0055ff', isDefault: false },
    ]);
    const same = { ...manifest, schemes: [{ id: 'ember', name: 'Ember', tokens: { colors: { background: '#ffffff', primary: '#0055ff' } } }, ...manifest.schemes] };
    expect(schemeDots(same as never).map(d => [d.id, d.isDefault])).toEqual([['ember', true], ['dark', false]]);
  });
  it('formats sizes', () => {
    expect(humanSize(500)).toBe('500 B');
    expect(humanSize(2048)).toBe('2.0 KB');
    expect(humanSize(3 * 1024 * 1024)).toBe('3.0 MB');
  });
});
