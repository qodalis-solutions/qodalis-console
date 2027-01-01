// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useEffect } from 'react';
import { I18nProvider, useI18n } from '../../i18n';
import { useConsoleCli, type ConsoleCli } from './useConsoleCli';

// The packs: a stand-in that tells which ones were asked for
const asked: string[] = [];
const failing = new Set<string>();
vi.mock('./languagePacks', () => ({
  loadLanguagePack: (locale: string) => {
    asked.push(locale);
    if (failing.has(locale)) return Promise.reject(new Error('offline'));
    return Promise.resolve(locale === 'en' ? undefined : { module: { name: `pack-${locale}` }, translations: { hello: `hello-${locale}` } });
  },
}));
vi.mock('@qodalis/cli-preset-full', () => ({ fullPreset: [{ name: 'preset' }] }));
vi.mock('./terminalUsers', () => ({ hasUsersSession: () => Promise.resolve(false), embeddedUsersModule: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ logout: vi.fn() }) }));

function translator() {
  const added: Array<[string, Record<string, string>]> = [];
  const locales: string[] = [];
  return {
    added,
    locales,
    service: { addTranslations: (l: string, t: Record<string, string>) => added.push([l, t]), setLocale: (l: string) => locales.push(l) },
  };
}
const engineWith = (service: unknown) => ({ getContext: () => ({ services: { get: () => service } }), setTheme: vi.fn() }) as never;

const seen = {} as { cli: ConsoleCli; setLocale: (l: 'en' | 'es' | 'de') => void };
const cliNow = () => seen.cli;
const setLocale = (l: 'en' | 'es' | 'de') => seen.setLocale(l);
function Harness() {
  const current = useConsoleCli();
  const { setLocale: change } = useI18n();
  // Read after every render, like a caller of the hook would
  useEffect(() => {
    seen.cli = current;
    seen.setLocale = change;
  });
  return null;
}
const mount = () => render(<I18nProvider><Harness /></I18nProvider>);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });

beforeEach(() => {
  asked.length = 0;
  failing.clear();
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useConsoleCli language pack', () => {
  it('starts the terminal with the pack of the Console language only', async () => {
    localStorage.setItem('qd_admin_locale', 'de');
    mount();
    expect(cliNow().modules).toBeUndefined();
    await settle();
    expect(asked).toEqual(['de']);
    expect(cliNow().modules?.map(m => m.name)).toEqual(['preset', 'pack-de']);
  });

  it('starts English with no pack at all', async () => {
    localStorage.setItem('qd_admin_locale', 'en');
    mount();
    await settle();
    expect(cliNow().modules?.map(m => m.name)).toEqual(['preset']);
  });

  it('starts the terminal without the pack when it cannot be loaded', async () => {
    localStorage.setItem('qd_admin_locale', 'de');
    failing.add('de');
    mount();
    await settle();
    expect(cliNow().modules?.map(m => m.name)).toEqual(['preset']);
  });

  it('loads the pack of a language chosen later, adds it to the running terminal and switches to it', async () => {
    localStorage.setItem('qd_admin_locale', 'en');
    mount();
    await settle();
    const t = translator();
    act(() => cliNow().onReady(engineWith(t.service)));
    await settle();
    expect(t.locales).toEqual(['en']);
    asked.length = 0;

    act(() => setLocale('es'));
    await settle();
    expect(asked).toEqual(['es']);
    expect(t.added).toEqual([['es', { hello: 'hello-es' }]]);
    expect(t.locales).toEqual(['en', 'es']);
  });

  it('applies the language chosen while the terminal was still starting when it is ready', async () => {
    localStorage.setItem('qd_admin_locale', 'en');
    mount();
    await settle();
    act(() => setLocale('de'));
    await settle();
    const t = translator();
    act(() => cliNow().onReady(engineWith(t.service)));
    await settle();
    expect(t.added).toEqual([['de', { hello: 'hello-de' }]]);
    expect(t.locales).toEqual(['de']);
  });

  it('keeps the terminal language when the new pack cannot be loaded', async () => {
    localStorage.setItem('qd_admin_locale', 'en');
    mount();
    await settle();
    const t = translator();
    act(() => cliNow().onReady(engineWith(t.service)));
    await settle();
    failing.add('es');
    act(() => setLocale('es'));
    await settle();
    expect(t.locales).toEqual(['en']);
    expect(t.added).toEqual([]);
  });
});
