import { createContext, useContext, useEffect, useMemo, useRef, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { KitProvider } from '../i18n/text';
import { OverlayScopeContext } from '../components/overlay';
import { EXTENSION_ID_ATTRIBUTE, scopeIdFor } from '../extensionScope';
import { useLiveReloadFrom, type LiveReloadOptions } from '../hooks/liveReload';
import { responseErrorText } from '../components/errorText';
import { RequireServerPlugin } from './serverPlugin';
import type { ServerPluginRequirement } from './serverPluginApi';
import { openSocket } from './socket';
import type {
    ConfigEditorMount,
    ConfigEditorProps,
    ConsoleExtension,
    ConsoleExtensionConfig,
    ConsoleExtensionContext,
    ConsoleMount,
    ConsoleOverview,
    ConsolePanel,
    ConsolePanelMount,
    OverviewCardSize,
    SocketParams,
} from './types';

/** The context a mounted extension reads (exported for the tests of hooks that read it). */
export const ExtensionContext = createContext<ConsoleExtensionContext | null>(null);

/**
 * Marks the element the Console gave this module with the id its CSS is scoped to, so the attribute and the
 * stylesheet's selector agree whatever id the host registered the module under. `ids` are the ids the stylesheet was
 * built for: given by the module's build (a module on the Console's shared runtime, see `@qodalis/console-kit/vite`),
 * else put into this bundle at build time (`__QD_EXTENSION_IDS__`). Returns the scope its overlays (modals, menus)
 * render in, for the React tree to carry.
 */
function scopeTo(element: HTMLElement, context: ConsoleExtensionContext, ids?: readonly string[]): { id: string | null } {
    const id = scopeIdFor(context.extension?.id, ids);
    if (id) element.setAttribute(EXTENSION_ID_ATTRIBUTE, id);
    return { id };
}

/**
 * Mounts a React root holding `App` with the Console's context and the kit's language; re-renders on theme, language,
 * path and settings changes.
 */
function mountReact(App: ComponentType, ids?: readonly string[]): ConsoleMount {
    return (element, context) => {
        const scope = scopeTo(element, context, ids);
        const root = createRoot(element);
        let current: ConsoleExtensionContext = { ...context };
        const render = () =>
            root.render(
                <OverlayScopeContext.Provider value={scope}>
                    <ExtensionContext.Provider value={current}>
                        <KitProvider locale={current.language}>
                            <App />
                        </KitProvider>
                    </ExtensionContext.Provider>
                </OverlayScopeContext.Provider>,
            );
        const update = (patch: Partial<ConsoleExtensionContext>) => {
            current = { ...current, ...patch };
            render();
        };
        const off = [
            context.onThemeChange((theme) => update({ theme })),
            context.onLanguageChange((language) => update({ language })),
            context.onPathChange((path) => update({ path })),
            // Older Consoles have no settings
            context.onConfigChange?.((config) => update({ config })) ?? (() => {}),
        ];
        render();
        return () => {
            off.forEach((unsubscribe) => unsubscribe());
            root.unmount();
        };
    };
}

/**
 * A panel's component as a mount, like a page: a React root of this bundle's own React (the Console renders nothing of
 * the module itself), with the Console's context and the kit's language; it follows the language and the theme while it
 * is open.
 */
function mountPanel(Body: ConsolePanel['component'], ids?: readonly string[]): ConsolePanelMount['mount'] {
    return (element, context, onClose) => {
        const scope = scopeTo(element, context, ids);
        const root = createRoot(element);
        let language = context.language;
        let theme = context.theme;
        const render = () =>
            // The Console's context keeps live getters (`path`, `config`): the panel's view inherits them and overrides what it follows
            root.render(
                <PanelRoot Body={Body} scope={scope} context={Object.create(context, { language: { value: language, enumerable: true }, theme: { value: theme, enumerable: true } })} onClose={onClose} />,
            );
        const off: Array<() => void> = [];
        try {
            off.push(
                context.onLanguageChange((next) => {
                    language = next;
                    render();
                }),
            );
            off.push(
                context.onThemeChange((next) => {
                    theme = next;
                    render();
                }),
            );
            // Older Consoles have no settings (`config` is read live from the context)
            off.push(context.onConfigChange?.(() => render()) ?? (() => {}));
        } catch (error) {
            // A start that fails leaves no root and no listener behind
            off.forEach((unsubscribe) => unsubscribe());
            root.unmount();
            throw error;
        }
        render();
        return () => {
            off.forEach((unsubscribe) => unsubscribe());
            root.unmount();
        };
    };
}

function PanelRoot({ Body, context, scope, onClose }: { Body: ConsolePanel['component']; context: ConsoleExtensionContext; scope: { id: string | null }; onClose(): void }) {
    return (
        <OverlayScopeContext.Provider value={scope}>
            <ExtensionContext.Provider value={context}>
                <KitProvider locale={context.language}>
                    <Body context={context} onClose={onClose} />
                </KitProvider>
            </ExtensionContext.Provider>
        </OverlayScopeContext.Provider>
    );
}

function toPanelMount({ component, ...panel }: ConsolePanel, ids?: readonly string[]): ConsolePanelMount {
    return { ...panel, mount: mountPanel(component, ids) };
}

/** An Overview card as a React component (rendered with `useConsole()` available). */
export interface OverviewCardComponent {
    id: string;
    size: OverviewCardSize;
    component: ComponentType;
}

export interface ExtensionOptions {
    /** Cards and attention items for the Console's Overview (register the module with `widgets: ["overview"]`). */
    overview?: {
        cards?: OverviewCardComponent[];
        attention?: ConsoleOverview['attention'];
    };
    /** Entries for the command palette (register the module with `widgets: ["palette"]`). */
    palette?: ConsoleExtension['palette'];
    /** A count next to the module's menu entry and the server events that refresh it (register the module with `widgets: ["menu"]`). */
    menuBadge?: ConsoleExtension['menuBadge'];
    menuBadgeEvents?: ConsoleExtension['menuBadgeEvents'];
    /**
     * Inputs for the Console's Config page by `editor` hint, as React components (register the module with
     * `widgets: ["config"]`). They render with `useConsole()` available and again on every change of their props.
     */
    configEditors?: Record<string, ComponentType<ConfigEditorProps>>;
    /**
     * The server plugin serving the page's API. When the page's first route (`api`) is answered as missing (404
     * without a JSON `{ error }`), the page says the plugin is not installed on this server, with a button opening it
     * in the marketplace's server plugins and the packages to add in code, instead of a failed request.
     */
    serverPlugin?: ServerPluginRequirement;
    /** A panel beside the pages (register the module with `widgets: ["panel"]`). */
    panel?: ConsolePanel;
    /**
     * The ids the module's stylesheet is scoped to (`data-qd-ext`), for a module built on the Console's shared runtime,
     * whose build cannot put them into the kit. The module's build (`@qodalis/console-kit/vite`) passes them; a module
     * does not set this itself.
     */
    scopeIds?: readonly string[];
}

/** A React config editor as a {@link ConfigEditorMount}: one root per entry, rendered again on every update. */
export function mountConfigEditor(Editor: ComponentType<ConfigEditorProps>, ids?: readonly string[]): ConfigEditorMount {
    return (element, props, context) => {
        const scope = scopeTo(element, context, ids);
        const root = createRoot(element);
        const render = (current: ConfigEditorProps) =>
            root.render(
                <OverlayScopeContext.Provider value={scope}>
                    <ExtensionContext.Provider value={context}>
                        <KitProvider locale={context.language}>
                            <Editor {...current} />
                        </KitProvider>
                    </ExtensionContext.Provider>
                </OverlayScopeContext.Provider>,
            );
        render(props);
        return { update: render, unmount: () => root.unmount() };
    };
}

/**
 * The extension for a React component: mounts a React root holding `App` with the Console's
 * context (`useConsole()`) and the kit's language, and renders again when the theme, the
 * language or the extension's path changes. `options.overview` adds cards to the Console's Overview.
 *
 * @example
 * ```tsx
 * export default defineExtension(() => {
 *     const { user } = useConsole();
 *     return <PageHeader title={`Hello ${user.name}`} />;
 * }, {
 *     overview: { cards: [{ id: 'count', size: 'stat', component: CountCard }] },
 * });
 * ```
 */
export function defineExtension(App: ComponentType, options: ExtensionOptions = {}): ConsoleExtension {
    const ids = options.scopeIds;
    const overview = options.overview;
    const requirement = options.serverPlugin;
    const Page: ComponentType = requirement
        ? function ServerPluginPage() {
              const context = useConsole();
              return (
                  <RequireServerPlugin
                      requirement={requirement}
                      fetcher={context.fetch}
                      provide={(fetch) => (
                          <ExtensionContext.Provider value={{ ...context, fetch }}>
                              <App />
                          </ExtensionContext.Provider>
                      )}
                  />
              );
          }
        : App;
    return {
        mount: mountReact(Page, ids),
        ...(overview
            ? {
                  overview: {
                      cards: (overview.cards ?? []).map((card) => ({ id: card.id, size: card.size, mount: mountReact(card.component, ids) })),
                      ...(overview.attention ? { attention: overview.attention } : {}),
                  },
              }
            : {}),
        ...(options.palette ? { palette: options.palette } : {}),
        ...(options.menuBadge ? { menuBadge: options.menuBadge, ...(options.menuBadgeEvents ? { menuBadgeEvents: options.menuBadgeEvents } : {}) } : {}),
        ...(options.panel ? { panel: toPanelMount(options.panel, ids) } : {}),
        ...(options.configEditors
            ? { configEditors: Object.fromEntries(Object.entries(options.configEditors).map(([hint, Editor]) => [hint, mountConfigEditor(Editor, ids)])) }
            : {}),
    };
}

/** The Console's context inside an extension made with {@link defineExtension}. */
export function useConsole(): ConsoleExtensionContext {
    const context = useContext(ExtensionContext);
    if (!context) throw new Error('useConsole() is only available inside defineExtension');
    return context;
}

/** {@link useConsole}, or `null` outside an extension (the Console's own pages, tests). */
export function useOptionalConsole(): ConsoleExtensionContext | null {
    return useContext(ExtensionContext);
}

/**
 * A marketplace plugin's settings (`qodalis.config` of its package.json): the stored values over the defaults, the
 * component rendering again when they change (Config page, `config set`). `undefined` for built-in extensions; `{}`
 * when the Console could not read them, so fall back to your defaults:
 *
 * ```tsx
 * const config = useExtensionConfig<{ refreshSeconds?: number }>();
 * const seconds = config?.refreshSeconds ?? 30;
 * ```
 */
export function useExtensionConfig<T extends object = ConsoleExtensionConfig>(): Partial<T> | undefined {
    return useConsole().config as Partial<T> | undefined;
}

/** A failed request: the HTTP status and the server's `error` text (or the status text). */
export class ApiError extends Error {
    constructor(
        readonly status: number,
        readonly error: string,
        readonly body?: unknown,
    ) {
        super(error);
        this.name = 'ApiError';
    }
}

/** Options of an {@link ExtensionApi} call. */
export interface ApiCallOptions {
    /** An optional request: its 401 does not sign the user out. */
    quiet?: boolean;
}

export interface ExtensionApi {
    get<T = unknown>(path: string, options?: ApiCallOptions): Promise<T>;
    post<T = unknown>(path: string, body?: unknown): Promise<T>;
    put<T = unknown>(path: string, body?: unknown): Promise<T>;
    patch<T = unknown>(path: string, body?: unknown): Promise<T>;
    del<T = unknown>(path: string): Promise<T>;
}

/** JSON helpers over the context's `fetch`: parsed bodies, {@link ApiError} for non-2xx answers. */
export function createApi(fetcher: ConsoleExtensionContext['fetch']): ExtensionApi {
    const call = async <T,>(method: string, path: string, body?: unknown, options: ApiCallOptions = {}): Promise<T> => {
        const res = await fetcher(path, {
            method,
            ...(options.quiet ? { quiet: true } : {}),
            ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
        });
        const text = await res.text();
        let parsed: unknown = undefined;
        if (text) {
            try {
                parsed = JSON.parse(text);
            } catch {
                parsed = text;
            }
        }
        if (!res.ok) {
            throw new ApiError(res.status, responseErrorText(res.status, res.statusText, text), parsed);
        }
        return parsed as T;
    };
    return {
        get: (path, options) => call('GET', path, undefined, options),
        post: (path, body) => call('POST', path, body),
        put: (path, body) => call('PUT', path, body),
        patch: (path, body) => call('PATCH', path, body),
        del: (path) => call('DELETE', path),
    };
}

/** {@link createApi} for the Console's `fetch`, inside an extension. */
export function useApi(): ExtensionApi {
    const { fetch } = useConsole();
    return useMemo(() => createApi(fetch), [fetch]);
}

/**
 * Calls `reload` shortly after the Console's server events of the given types (`job:*`, `fs:changed`, …): a burst
 * of events causes one reload, `delay` ms after the last; `paused` keeps them for later, `filter` picks events.
 */
export function useLiveReload(patterns: string | readonly string[], reload: () => void, options: LiveReloadOptions = {}): void {
    const { onServerEvent, onDataChanged } = useConsole();
    useLiveReloadFrom(onServerEvent, patterns, reload, { ...options, onDataChanged });
}

/**
 * Calls `reload` shortly after server events matching `patterns` (`databases:migration-run`, `job:*`): a burst of events
 * causes one call, `delay` ms after the last. `reload` may change on every render.
 */
export function useServerEvents(patterns: string | readonly string[], reload: () => void, delay = 500): void {
    const { onServerEvent, onDataChanged } = useConsole();
    const reloadRef = useRef(reload);
    useEffect(() => {
        reloadRef.current = reload;
    });
    const key = typeof patterns === 'string' ? patterns : patterns.join('\n');
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const fire = () => {
            clearTimeout(timer);
            timer = setTimeout(() => reloadRef.current(), delay);
        };
        const offs = key.split('\n').map((pattern) => onServerEvent(pattern, fire));
        if (onDataChanged) offs.push(onDataChanged(fire));
        return () => {
            clearTimeout(timer);
            offs.forEach((off) => off());
        };
    }, [onServerEvent, onDataChanged, key, delay]);
}

/**
 * Opens WebSockets to server paths with the Console's session: `const open = useOpenSocket();
 * const ws = await open('/ws/v1/qd/docker/exec', { container, cols, rows })`. A single-use ticket is asked first and
 * sent as `?ticket=` (none on a server without tickets); see {@link openSocket}. The function is stable.
 */
export function useOpenSocket(): (path: string, params?: SocketParams) => Promise<WebSocket> {
    const context = useConsole();
    const ref = useRef(context);
    useEffect(() => {
        ref.current = context;
    });
    return useMemo(() => (path: string, params?: SocketParams) => openSocket(ref.current, path, params), []);
}
