import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ICliServerAuthTokenProvider_TOKEN } from '@qodalis/cli-core';
import type { CliOptions, ICliModule } from '@qodalis/cli-core';
import type { CliEngine } from '@qodalis/react-cli';
import { fullPreset } from '@qodalis/cli-preset-full';
import type { ConsoleTheme } from '@qodalis/console-kit';
import { getToken } from '../../api/client';
import { useI18n } from '../../i18n';
import { useAuth } from '../../context/AuthContext';
import { getBranding } from '../../branding';
import { useDocumentTheme } from '../extension/useDocumentTheme';
import { embeddedUsersModule, hasUsersSession } from './terminalUsers';
import { loadLanguagePack, type LanguagePack } from './languagePacks';
import { TERMINAL_FONT, terminalTheme } from './terminalTheme';

const SERVER_NAME = 'current';

/**
 * Lets the embedded CLI use the Console's sign-in: the admin token as bearer
 * header for HTTP, and a single-use ticket for WebSockets (protected servers
 * reject tokens in URLs; CLI versions without ticket support ignore it).
 *
 * Passed as a service (not a module) so it is registered before the engine
 * connects to the server.
 */
const consoleAuthProvider = {
  getHeaders: (name: string): Record<string, string> => {
    const token = getToken();
    return name === SERVER_NAME && token ? { Authorization: `Bearer ${token}` } : {};
  },
  getWebSocketParams: async (name: string): Promise<Record<string, string> | undefined> => {
    if (name !== SERVER_NAME) return undefined;
    const token = getToken();
    if (!token) return {};
    const res = await fetch('/api/v1/qd/sessions/ws-ticket', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
    }).catch(() => undefined);
    if (!res?.ok) return {}; // server without the users plugin: connect without a ticket
    const body = (await res.json().catch(() => null)) as { ticket?: unknown } | null;
    return typeof body?.ticket === 'string' ? { ticket: body.ticket } : {};
  },
};

export const consoleCliServices = { [ICliServerAuthTokenProvider_TOKEN]: consoleAuthProvider };

/**
 * The terminal's options: the Console's server, the wasm accelerator, the
 * server's name for the terminal (admin plugin branding; "Web CLI" without it)
 * and the Console's scheme (later switches go through `engine.setTheme`).
 * Built when the terminal opens, after the branding was loaded.
 */
export function terminalOptions(scheme: ConsoleTheme): CliOptions & { wasmUrl?: string } {
  const cli = getBranding().cli;
  return {
    servers: [{ name: SERVER_NAME, url: window.location.origin }],
    // A theme the user applies with the CLI's `theme` command still wins until `theme reset`
    theme: scheme,
    // Readable at the Console's density: a real monospace font at 14px, and any color a command prints is lifted
    // to 4.5:1 against the terminal's background (dimmed text and colors meant for a dark terminal included)
    terminalOptions: { fontFamily: TERMINAL_FONT, fontSize: 14, lineHeight: 1.25, minimumContrastRatio: 4.5 },
    // Shipped by scripts/copy-wasm.mjs; used by CLI versions that support wasmUrl
    wasmUrl: `${import.meta.env.BASE_URL}assets/wasm/qodalis_cli_wasm_bg.wasm`,
    // The banner once per browser (the engine keeps the display in localStorage); `configure set system.welcomeMessage` still wins
    welcome: { show: 'once' },
    ...(cli ? { branding: { name: cli.name } } : {}),
  };
}

interface CliTranslator {
  setLocale(locale: string): void;
  addTranslations(locale: string, translations: Record<string, string>): void;
}

/**
 * The CLI's own translation service (same locale codes as the Console). A terminal that started in another language
 * does not have this language's pack: it is loaded now (only this one) and added to the running terminal first.
 * When the pack cannot be loaded the terminal keeps the language it has.
 */
async function setCliLocale(engine: CliEngine | null, locale: string, isCurrent: () => boolean): Promise<void> {
  const translator = engine?.getContext()?.services?.get<CliTranslator>('cli-translation-service');
  if (!translator) return;
  let pack: LanguagePack | undefined;
  try {
    pack = await loadLanguagePack(locale);
  } catch (error) {
    console.warn(`The terminal's ${locale} language pack could not be loaded`, error);
    return;
  }
  // A later change of the Console's language wins over this one
  if (!isCurrent()) return;
  if (pack) translator.addTranslations(locale, pack.translations);
  translator.setLocale(locale);
}

export interface ConsoleCli {
  options: CliOptions & { wasmUrl?: string };
  services: typeof consoleCliServices;
  /** The modules to start the CLI with; undefined while the session check is still answering (the CLI takes them once). */
  modules: ICliModule[] | undefined;
  /** For the CLI's `onReady`: applies the Console's language and scheme and follows later changes. */
  onReady: (engine: CliEngine) => void;
}

/**
 * What a terminal inside the Console needs, shared by the Terminal page and the CLI panel: the server and sign-in,
 * the modules (the users plugin as the Console's user, when the server has it; the language packs), and the
 * Console's language and light/dark scheme, followed live.
 */
export function useConsoleCli(): ConsoleCli {
  const { t, locale } = useI18n();
  const { logout } = useAuth();
  const scheme = useDocumentTheme();
  const [options] = useState(() => terminalOptions(scheme));
  // With the users plugin the terminal's user is the Console's (false: no users plugin,
  // undefined: still checking; the CLI takes its modules once, so it waits for the answer)
  const [usersSession, setUsersSession] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    hasUsersSession().then(has => {
      if (!cancelled) setUsersSession(has);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  // The pack of the language the terminal opens in (none for English); the CLI takes its modules once, so it waits for it too.
  // A failed load opens the terminal in English.
  const [pack, setPack] = useState<LanguagePack | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    loadLanguagePack(locale).then(
      found => {
        if (!cancelled) setPack(found ?? null);
      },
      () => {
        if (!cancelled) setPack(null);
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the language the terminal opens in; later changes are applied to the running terminal
  }, []);
  // The sign-in hint stays in the language the terminal opened with
  const signInHint = t('terminal.signInHint');
  const modules = useMemo(
    () => {
      if (usersSession === undefined || pack === undefined) return undefined;
      // fullPreset: the commands CLI 2 had built in, and serverModule, which connects the terminal to this server
      const languageModules = pack ? [pack.module] : [];
      return usersSession ? [...fullPreset, embeddedUsersModule(SERVER_NAME, logout, signInHint), ...languageModules] : [...fullPreset, ...languageModules];
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- built once, when the check answers
    [usersSession, pack],
  );
  const engineRef = useRef<CliEngine | null>(null);
  // The CLI may keep the onReady callback from its first render: read the locale
  // through a ref so a language switched before the engine was ready still applies.
  const localeRef = useRef(locale);
  const schemeRef = useRef(scheme);

  // Keep the embedded CLI in the Console's language (on every change once ready)
  useEffect(() => {
    localeRef.current = locale;
    void setCliLocale(engineRef.current, locale, () => localeRef.current === locale);
  }, [locale]);

  // Follow the Console's light/dark switch live (the viewer's theme control, Device following the OS)
  useEffect(() => {
    if (schemeRef.current === scheme) return;
    schemeRef.current = scheme;
    engineRef.current?.setTheme(terminalTheme(scheme));
  }, [scheme]);

  const onReady = useCallback((engine: CliEngine) => {
    engineRef.current = engine;
    const locale = localeRef.current;
    void setCliLocale(engine, locale, () => localeRef.current === locale);
    // The Console's own light colors, or a scheme that changed while the terminal was starting
    if (schemeRef.current === 'light' || schemeRef.current !== options.theme) engine.setTheme(terminalTheme(schemeRef.current));
  }, [options]);

  return { options, services: consoleCliServices, modules, onReady };
}
