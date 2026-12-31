import type { ComponentType } from 'react';

/** An extension as the server lists it (`GET /api/v1/qd/console/extensions`, see docs/extensions.md). */
export interface ConsoleExtensionInfo {
    id: string;
    title: string;
    titles?: Record<string, string>;
    icon?: string;
    /** Sidebar section (`overview`, `operations`, `data`, `access`, `system`), or `account`: the account menu. */
    group?: string;
    order?: number;
    permission?: string;
    entry: string;
    styles?: string[];
    version?: string;
    /**
     * Slots the module fills besides its page: `overview` (cards and attention items on the Console's Overview),
     * `palette` (entries in the command palette), `menu` (a count next to the module's entry in the menu: `menuBadge`).
     */
    widgets?: string[];
    /**
     * Where the module searches, below its page, ending where the text goes (e.g. `/?q=`): the command palette offers
     * "Search <title> for …".
     */
    search?: string;
    /**
     * `marketplace`: installed at runtime from the marketplace (its settings are the `console-plugins` config
     * provider's section with the extension's id); absent for the server's built-in extensions.
     */
    source?: string;
    /** The npm package of a marketplace extension (`@acme/dashboard-kanban`); its settings are read with it. */
    package?: string;
    /**
     * `false`: left out of the sidebar and the drawer (an administrator hid it with the "Show in the left menu" switch
     * of the plugin's page). The page stays in the command palette, on the Plugins page and at its address.
     */
    menu?: boolean;
}

/** The types a marketplace plugin's setting may have (no `secret`: a plugin running in the browser cannot keep one). */
export type ConsolePluginConfigType = 'string' | 'number' | 'boolean' | 'string[]' | 'enum' | 'json' | 'duration' | 'url' | 'connection';

/** A setting's value as JSON gives it. */
export type ConsolePluginConfigValue = string | number | boolean | string[] | null | unknown[] | { [key: string]: unknown };

/**
 * A setting a marketplace plugin declares in its package.json (`qodalis.config.entries`), with the config providers'
 * entry model: the server makes it an entry of the `console-plugins` provider's section for the plugin.
 */
/** A condition on another setting of the plugin (or of the same row): `equals`, `in`, `notEmpty`, `startsWith` (text or list of texts), `anyOf` (a list of conditions, one must hold). */
export interface ConsolePluginConfigVisibleWhen {
    key?: string;
    equals?: string | number | boolean | null;
    in?: Array<string | number | boolean | null>;
    notEmpty?: boolean;
    startsWith?: string | string[];
    anyOf?: ConsolePluginConfigVisibleWhen[];
}

export interface ConsolePluginConfigEntry {
    /** `^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$`. */
    key: string;
    label?: string;
    description?: string;
    type: ConsolePluginConfigType;
    /** Must satisfy its own validation. */
    default: ConsolePluginConfigValue;
    validation?: {
        /** Numbers: the smallest value; strings: the shortest length; lists: the fewest items; durations: milliseconds. */
        min?: number;
        max?: number;
        pattern?: string;
        /** `enum`: the choices; `string`, `string[]`: the allowed values. */
        options?: string[];
        required?: boolean;
    };
    /** An example shown in the empty input. */
    placeholder?: string;
    /** Shown after a number. */
    unit?: string;
    /** A sub-heading inside the plugin's settings. */
    group?: string;
    /** Under a collapsed "Advanced". */
    advanced?: boolean;
    /** Shown only while another setting of the plugin has this value. */
    visibleWhen?: ConsolePluginConfigVisibleWhen;
    /** The options come from the server (`GET /config/choices/{provider}`). */
    choices?: { provider: string; params?: Record<string, string | number | boolean>; allowCustom?: boolean };
    /** A `connection` setting: which connections can be chosen. */
    connection?: { kind?: string; types?: string[]; optional?: boolean };
    /** A `json` setting edited as rows. */
    items?: { fields: Array<Record<string, unknown> & { key: string; type: ConsolePluginConfigType }>; keyField?: string };
}

/** `qodalis.config` of a Console plugin's package.json: at most 50 entries, 32 KB of JSON. */
export interface ConsolePluginConfig {
    entries: ConsolePluginConfigEntry[];
}

/** A marketplace plugin's settings as it reads them: its stored values over the defaults, by key. */
export type ConsoleExtensionConfig = Record<string, ConsolePluginConfigValue>;

export type ConsoleTheme = 'light' | 'dark';

/** The query of a WebSocket the extension opens (`openSocket`): undefined and null values are left out. */
export type SocketParams = Record<string, string | number | boolean | undefined | null>;

/** What the Console gives an extension when it mounts it (context API version 1). */
export interface ConsoleExtensionContext {
    /** The extension's own registration. */
    extension: ConsoleExtensionInfo;
    /** The server's API base, e.g. `https://host` or `https://host/prefix` (no trailing slash). */
    apiBase: string;
    /**
     * fetch against the server: a path (`/api/v1/qd/...`) is resolved against `apiBase`, with the
     * Console's credentials and JSON headers; a 401 signs the user out as the Console's own requests do, unless
     * `quiet` (an optional request the user may not be allowed: its 401 is just an answer).
     */
    fetch(path: string, init?: RequestInit & { quiet?: boolean }): Promise<Response>;
    /**
     * Sends a body (a `FormData` for an upload) with progress: the same credentials, base and 401 handling as `fetch`, over
     * XHR so `onProgress` gets the bytes sent (`loaded` of `total`, from the request body). `signal` cancels it (the promise
     * rejects with an `AbortError`). Optional: Consoles without it get the kit's fallback (`useUploader`), which has no
     * progress; tests give a fake one (`fakeConsole`).
     */
    upload?(path: string, body: FormData, options?: { method?: string; onProgress?: (loaded: number, total: number) => void; signal?: AbortSignal; quiet?: boolean }): Promise<Response>;
    /**
     * Says whether the page has unsaved changes: while `true`, the Console asks before an in-app navigation leaves the page
     * (and before the tab closes). Optional: older Consoles lack it; the kit's `useUnsavedChanges` calls it.
     */
    setUnsavedChanges?(unsaved: boolean): void;
    user: { id: string; name: string; email?: string };
    permissions: string[];
    /** Wildcard-aware, the same matcher the Console uses. */
    hasPermission(permission: string): boolean;
    theme: ConsoleTheme;
    onThemeChange(listener: (theme: ConsoleTheme) => void): () => void;
    language: string;
    onLanguageChange(listener: (language: string) => void): () => void;
    /** The extension's own routing below `/x/<id>`: e.g. `/` or `/plugins/abc?tab=log`. */
    path: string;
    navigate(path: string, options?: { replace?: boolean }): void;
    onPathChange(listener: (path: string) => void): () => void;
    /**
     * Server events (`/ws/v1/qd/events`, the Console's own socket): `pattern` is a type (`databases:migration-run`), a
     * prefix (`job:*`) or `*`. The event is the message as the server sent it (`{ type, ... }`). Returns the
     * unsubscribe function.
     */
    /**
     * A marketplace plugin's settings (`qodalis.config` of its package.json): the stored values over the defaults,
     * read before the plugin mounts. `undefined` for built-in extensions, and on Consoles before settings. When the
     * Console could not read them, `{}`: use your own defaults (`config.refreshSeconds ?? 30`).
     */
    config?: ConsoleExtensionConfig;
    /**
     * Calls `listener` with the new settings each time someone changes them (Config page, `config set`), live. Returns
     * the unsubscribe function. Absent on Consoles before settings; never called for built-in extensions.
     */
    onConfigChange?(listener: (config: ConsoleExtensionConfig) => void): () => void;
    onServerEvent(pattern: string, listener: (event: Record<string, unknown>) => void): () => void;
    notify(message: string, kind?: 'success' | 'error' | 'info'): void;
    /**
     * Opens a WebSocket to a server path (`/ws/v1/qd/...`) with a single-use ticket, as the Console opens its own.
     * Optional: Consoles without it get the kit's implementation through `openSocket(context, ...)` / `useOpenSocket()`,
     * which is what extensions call; tests give a fake one (`fakeConsole`).
     */
    openSocket?(path: string, params?: SocketParams): Promise<WebSocket>;
    confirm(options: { title: string; message?: string; confirmText?: string; danger?: boolean }): Promise<boolean>;
    /** The Console's version (e.g. `1.0.0-beta.33`). */
    consoleVersion: string;
    apiVersion: 1;
    /**
     * What is on screen: the Console's route (e.g. `/x/flows/runs/42`) and the item the page publishes with
     * `usePageContext` (none while the page has no selection). The assistant sends it as the context of a message.
     */
    page(): { route: string; page?: PageContextValue };
    /** Publishes (or, with `undefined`, clears) the page's selection; `usePageContext` calls it. Absent on Consoles before the assistant. */
    setPage?(value: PageContextValue | undefined): void;
    /**
     * The address of a Console route (`/x/flows/runs/9`) under the base the Console is served at (`/qd/admin`), for a
     * link the browser can open in a new tab. Absent on Consoles before the assistant: the route is the address.
     */
    hrefFor?(route: string): string;
    /**
     * Shows the page behind a panel again, so it loads its data anew (it mounts again: what is not in the address is
     * lost). The assistant asks for it after a call that changed something. Absent on Consoles before the assistant.
     */
    reloadPage?(): void;
    /**
     * Tells the other extensions that data changed (the assistant ran a change): every `onDataChanged` handler of
     * another context runs (a throwing one is skipped). True when the routed page in view has at least one; false
     * when it has none (panels and widgets do not count), so the caller may fall back to `reloadPage`. Raw
     * `onServerEvent` listeners never get this signal. Absent on Consoles before this signal.
     */
    notifyDataChanged?(): boolean;
    /**
     * Subscribes `handler` to the "data changed" signal of `notifyDataChanged`: read your data again. `useLiveReload`
     * and `useServerEvents` do it for you (their `filter` does not apply to this signal); returns the unsubscribe
     * function. Absent on Consoles before this signal.
     */
    onDataChanged?(handler: () => void): () => void;
    /** Opens a Console route (`/x/flows/runs/9`, `/plugins/ai`) in the page behind a panel; `navigate` only goes below the extension's own page. */
    openRoute?(route: string): void;
}

/** The item a page shows, as the assistant's context sees it: `kind` is the plugin's own word (`flow`, `run`, `report`, `task`). */
export interface PageContextValue {
    plugin: string;
    kind: string;
    id: string;
    title: string;
    data?: unknown;
}

/** A panel beside the pages (registered with `widgets: ["panel"]`): a button in the menu opens it, as a React component the module writes. */
export interface ConsolePanel {
    label: string;
    /** `label` by language (`{ de: '…' }`). */
    labels?: Record<string, string>;
    icon?: string;
    /** `Mod+J`: toggles the panel. */
    shortcut?: string;
    component: ComponentType<{ context: ConsoleExtensionContext; onClose(): void }>;
    /** A count on the button (e.g. approvals waiting); `undefined` or 0 shows nothing. */
    badge?(context: ConsoleExtensionContext): Promise<number | undefined>;
}

/**
 * What a module's extension exposes for its panel: the same as {@link ConsolePanel} but mounted into an element, as a
 * page is. A module carries its own React: the Console cannot render the module's components in its own React tree
 * (the hooks would have no dispatcher), so the module renders them in a root of its own.
 */
export interface ConsolePanelMount extends Omit<ConsolePanel, 'component'> {
    /** Renders the panel into `element` with the Console's context; `onClose` closes it. Returns the cleanup. */
    mount(element: HTMLElement, context: ConsoleExtensionContext, onClose: () => void): () => void;
}

/** Renders into `element` with the Console's context; returns a cleanup function, or nothing. */
export type ConsoleMount = (
    element: HTMLElement,
    context: ConsoleExtensionContext,
) => void | (() => void) | Promise<void | (() => void)>;

/**
 * Where an Overview card goes: `stat` in the row of figures at the top (a `StatCard`), `half` beside another half
 * card, `full` across the page.
 */
export type OverviewCardSize = 'stat' | 'half' | 'full';

/** A card a module adds to the Console's Overview. Its context's `navigate` opens the module's page. */
export interface OverviewCard {
    /** Unique within the module. */
    id: string;
    size: OverviewCardSize;
    mount: ConsoleMount;
    /**
     * Where a click on the card goes, below the module's page (`/x/<id><path>`, e.g. `/?tab=runs`). Without it the
     * card opens the module's page. Clicks on buttons and links inside the card are the card's own.
     */
    path?: string;
}

/** Something on the Overview's "Needs attention" list (a failing job, a database with problems). */
export interface AttentionItem {
    /** Unique within the module. */
    id: string;
    level: 'error' | 'warning';
    title: string;
    detail?: string;
    /** When it happened (ISO): newest first in the list. */
    time?: string;
    /** Below the module's page (`/x/<id><path>`), opened on click. */
    path?: string;
}

/** What a module shows on the Overview (registered with `widgets: ["overview"]`). */
export interface ConsoleOverview {
    cards?: OverviewCard[];
    /** The module's items for "Needs attention"; asked when the Overview opens and again every minute. */
    attention?(context: ConsoleExtensionContext): Promise<AttentionItem[]>;
}

/** An entry a module adds to the command palette (Ctrl+K), listed under its title. */
export interface PaletteEntry {
    /** Unique within the module. */
    id: string;
    label: string;
    /** Shown after the label, also searched (an id, a group). */
    hint?: string;
    icon?: string;
    /** Below the module's page (`/x/<id><path>`). */
    path: string;
}

/** An entry of the Console's Config page, as a config editor sees it (the server's config provider entry). */
export interface ConfigEditorEntry {
    key: string;
    label: string;
    description: string;
    /** `string`, `number`, `boolean`, `string[]`, `enum`, `secret`, `json`, `duration` or `url`. */
    type: string;
    /** The editor hint the entry asked for (`cron`, `origins`, ...). */
    editor?: string;
    default: unknown;
    validation?: { min?: number; max?: number; pattern?: string; options?: string[]; required?: boolean };
}

/** What a config editor renders: the entry, the value being edited, and where to report a new one. */
export interface ConfigEditorProps {
    entry: ConfigEditorEntry;
    /** The value being edited (the saved value until the user changes it). */
    value: unknown;
    /** Reports the new value; the page validates it with the entry's rules and shows it in the diff before saving. */
    onChange(value: unknown): void;
    /** Read-only entry, or the page is saving. */
    disabled: boolean;
    /** The page's message for the current value (a validation or server error), if any. */
    error?: string;
}

/** A mounted config editor: `update` gets new props on every change, `unmount` removes it. */
export interface ConfigEditorHandle {
    update(props: ConfigEditorProps): void;
    unmount?(): void;
}

/**
 * Renders an input for config entries with one `editor` hint into `element` (Config page, a module registered with
 * `widgets: ["config"]`).
 */
export type ConfigEditorMount = (
    element: HTMLElement,
    props: ConfigEditorProps,
    context: ConsoleExtensionContext,
) => ConfigEditorHandle | void;

/** The module an extension's entry exports (default export, or a named `extension`). */
export interface ConsoleExtension {
    /** Renders the page into `element`; returns a cleanup function, or nothing. */
    mount: ConsoleMount;
    /** Cards and attention items for the Console's Overview (registered with `widgets: ["overview"]`). */
    overview?: ConsoleOverview;
    /** Entries for the command palette, asked each time it opens (registered with `widgets: ["palette"]`). */
    /**
     * `query` is the text typed in the palette (settled 250 ms after the last key; empty when it opens): a module that
     * lists many things searches its server for it instead of loading them all. It is asked again when the text changes.
     */
    palette?(context: ConsoleExtensionContext, query: string): Promise<PaletteEntry[]>;
    /**
     * A count shown next to the module's entry in the sidebar and the phone menu (registered with `widgets: ["menu"]`), for what
     * waits for the person: `null` or `0` shows nothing. Asked when the Console starts, every 30 seconds, and (at most every
     * few seconds) when a server event matching `menuBadgeEvents` arrives; never asked of a person without the module's
     * `permission`. A failure only leaves the number out.
     */
    menuBadge?(context: ConsoleExtensionContext): Promise<number | null>;
    /** Server event patterns (`task:*`) that make the Console ask `menuBadge` again. */
    menuBadgeEvents?: string[];
    /**
     * Inputs for the Config page by `editor` hint (`{ cron: mountCronEditor }`), used for every entry with that hint
     * (registered with `widgets: ["config"]`).
     */
    configEditors?: Record<string, ConfigEditorMount>;
    /** A panel beside the pages, opened from the menu (registered with `widgets: ["panel"]`). */
    panel?: ConsolePanelMount;
}
