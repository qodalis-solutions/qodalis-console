/**
 * Test helpers for Console extensions (`@qodalis/console-kit/testing`): a fake Console context and
 * mounting into the document, for tests with @testing-library/react and a DOM (jsdom).
 */
import { useImperativeHandle, useRef } from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react';
import type { CodeEditorProps } from './components/code/CodeEditor';
import type { ConsoleExtension, ConsoleExtensionConfig, ConsoleExtensionContext, PageContextValue, SocketParams } from './extension/types';
import { matchesEventPattern } from './hooks/liveReload';
import { resetPermissionCatalog } from './hooks/usePermissionCatalog';

export { fakeFileServer, fakeTicket } from './files/fakeFileServer';
export { stubBrowser } from './files/testSetup';
export type { FakeFile, FakeFileServer, FakeFileServerOptions } from './files/fakeFileServer';

/** Answers the extension's requests in tests: a path and its init, as `context.fetch` gets them. */
export type FakeServer = (path: string, init?: RequestInit) => Response | Promise<Response>;

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * A WebSocket stand-in for an extension's `openSocket` in tests: what the page sent (`sent`, `messages()` parsed), and
 * the server's side (`open()`, `receive(data)`, `drop(code)`). Handlers work as on a WebSocket (`onmessage`,
 * `addEventListener`).
 */
export class FakeSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readyState = FakeSocket.CONNECTING;
  binaryType: BinaryType = 'blob';
  readonly sent: string[] = [];
  /** The close code the page used (`close(code)`), or the server's (`drop(code)`). */
  closeCode: number | undefined;
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onclose: ((e: CloseEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;

  constructor(readonly path: string, readonly params: SocketParams = {}) {
    super();
  }

  /** The URL as the page would have opened it (path and query, no ticket). */
  get url(): string {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(this.params)) if (v !== undefined && v !== null) query.set(k, String(v));
    const text = query.toString();
    return text ? `${this.path}?${text}` : this.path;
  }

  /** What the page sent, parsed as JSON where it is. */
  messages(): unknown[] {
    return this.sent.map(text => {
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    });
  }

  send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
    if (this.readyState !== FakeSocket.OPEN) throw new Error('InvalidStateError: the socket is not open');
    this.sent.push(typeof data === 'string' ? data : String(data));
  }

  close(code?: number): void {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.closeCode = code;
    this.readyState = FakeSocket.CLOSED;
    this.fire('close', new CloseEvent('close', { code: code ?? 1005 }));
  }

  /** The server accepted the connection. */
  open(): void {
    act(() => {
      this.readyState = FakeSocket.OPEN;
      this.fire('open', new Event('open'));
    });
  }

  /** The server sent a message (an object is sent as JSON). */
  receive(data: unknown): void {
    act(() => this.fire('message', new MessageEvent('message', { data: typeof data === 'string' ? data : JSON.stringify(data) })));
  }

  /** The server (or the network) closed the connection. */
  drop(code = 1006): void {
    act(() => {
      if (this.readyState === FakeSocket.CLOSED) return;
      this.closeCode = code;
      this.readyState = FakeSocket.CLOSED;
      this.fire('close', new CloseEvent('close', { code }));
    });
  }

  private fire(type: 'open' | 'message' | 'close' | 'error', event: Event): void {
    const handler = (this as unknown as Record<string, ((e: Event) => void) | null>)[`on${type}`];
    handler?.call(this, event);
    this.dispatchEvent(event);
  }
}

/**
 * A Console for tests: its path (with the query), the requests the extension made, and its context. `config` makes it
 * a marketplace plugin with these settings; `setConfig` changes them as the Config page would (live).
 */
export function fakeConsole(id: string, options: {
  server: FakeServer;
  path?: string;
  permissions?: string[];
  language?: string;
  config?: ConsoleExtensionConfig;
  /** `openSocket` fails with this (as when no ticket can be had); otherwise each call makes a {@link FakeSocket}. */
  socketError?: Error;
  /** Replaces `context.upload` (default: sends the form through `server` and reports 0 then all bytes). */
  upload?: ConsoleExtensionContext['upload'];
  /** The answer of `context.confirm` (default: confirmed). */
  confirm?: boolean;
}) {
  // Each fake Console starts without the permission catalog an earlier test fetched
  resetPermissionCatalog();
  const state = {
    path: options.path ?? '/',
    requests: [] as Array<{ path: string; method: string; body?: unknown; quiet?: boolean }>,
    notices: [] as Array<{ message: string; kind?: string }>,
    /** Whether the extension said it has unsaved changes (`setUnsavedChanges`). */
    unsaved: false,
    /** The sockets the extension opened, oldest first. */
    sockets: [] as FakeSocket[],
    /** What the page published with `usePageContext` (none after it unmounted). */
    page: undefined as PageContextValue | undefined,
    /** How many times the extension asked the Console to show its page again. */
    reloads: 0,
    /** How many times the extension signalled "data changed" (`notifyDataChanged`). */
    dataChanges: 0,
    /** The Console routes the extension opened with `openRoute`, oldest first. */
    opened: [] as string[],
  };
  const eventListeners = new Set<{ pattern: string; listener: (event: Record<string, unknown>) => void }>();
  const dataListeners = new Set<() => void>();
  const pathListeners = new Set<(p: string) => void>();
  const configListeners = new Set<(config: ConsoleExtensionConfig) => void>();
  let config = options.config;
  const permissions = options.permissions ?? ['*'];
  const context: ConsoleExtensionContext = {
    extension: { id, title: id, entry: '/x.js', ...(options.config ? { source: 'marketplace' } : {}) },
    apiBase: '',
    fetch: async (path, init) => {
      state.requests.push({
        path,
        method: init?.method ?? 'GET',
        ...(init?.body ? { body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body } : {}),
        ...(init?.quiet ? { quiet: true } : {}),
      });
      return options.server(path, init);
    },
    upload: options.upload ?? (async (path, body, uploadOptions) => {
      uploadOptions?.onProgress?.(0, 1);
      const answer = await context.fetch(path, { method: uploadOptions?.method ?? 'POST', body, signal: uploadOptions?.signal });
      uploadOptions?.onProgress?.(1, 1);
      return answer;
    }),
    setUnsavedChanges: unsaved => { state.unsaved = unsaved; },
    user: { id: '1', name: 'root' },
    permissions,
    hasPermission: p => permissions.includes('*') || permissions.includes(p),
    theme: 'light',
    onThemeChange: () => () => {},
    language: options.language ?? 'en',
    onLanguageChange: () => () => {},
    get path() { return state.path; },
    navigate: to => {
      state.path = to;
      pathListeners.forEach(fn => fn(to));
    },
    onPathChange: fn => {
      pathListeners.add(fn);
      return () => void pathListeners.delete(fn);
    },
    get config() { return config; },
    onConfigChange: fn => {
      configListeners.add(fn);
      return () => void configListeners.delete(fn);
    },
    onServerEvent: (pattern, listener) => {
      const entry = { pattern: String(pattern), listener };
      eventListeners.add(entry);
      return () => void eventListeners.delete(entry);
    },
    notify: (message, kind) => void state.notices.push({ message, kind }),
    confirm: async () => options.confirm ?? true,
    openSocket: async (path, params = {}) => {
      if (options.socketError) throw options.socketError;
      const socket = new FakeSocket(path, params);
      state.sockets.push(socket);
      return socket as unknown as WebSocket;
    },
    consoleVersion: 'test',
    apiVersion: 1,
    page: () => ({ route: `/x/${id}${state.path === '/' ? '' : state.path}`, ...(state.page ? { page: state.page } : {}) }),
    setPage: value => void (state.page = value),
    hrefFor: route => `/qd/admin${route}`,
    reloadPage: () => void (state.reloads += 1),
    onDataChanged: handler => {
      dataListeners.add(handler);
      return () => void dataListeners.delete(handler);
    },
    notifyDataChanged: () => {
      state.dataChanges += 1;
      const heard = [...dataListeners];
      act(() => heard.forEach(handler => {
        try { handler(); } catch { /* a throwing listener does not stop the rest */ }
      }));
      return heard.length > 0;
    },
    openRoute: route => void state.opened.push(route),
  };
  /** New settings, as when someone saves them on the Config page. */
  const setConfig = (next: ConsoleExtensionConfig) => {
    config = next;
    act(() => configListeners.forEach(fn => fn(next)));
  };
  /** A server event (`{ type, ... }`, as the Console's socket delivers it) to the listeners whose pattern matches. */
  const emit = (event: Record<string, unknown> & { type: string }) => {
    act(() => {
      for (const { pattern, listener } of [...eventListeners]) if (matchesEventPattern(event.type, pattern)) listener(event);
    });
  };
  return { state, context, setConfig, emit };
}

/** Mounts the extension into a new element of the document; returns the unmount. */
export async function mountExtension(extension: ConsoleExtension, context: ConsoleExtensionContext): Promise<() => void> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  let cleanup: void | (() => void);
  await act(async () => {
    cleanup = await extension.mount(host, context);
  });
  return () => {
    act(() => {
      if (typeof cleanup === 'function') cleanup();
    });
    host.remove();
  };
}

type Matcher = string | RegExp;

const matches = (actual: string, wanted: Matcher) => (typeof wanted === 'string' ? actual.trim() === wanted : wanted.test(actual));

/** The trigger of the Select or MultiSelect with this accessible name (the search field inside its list is skipped). */
function selectTrigger(label: Matcher): HTMLElement {
  const found = screen.getAllByRole('combobox', { name: label }).filter(el => el.getAttribute('aria-haspopup') === 'listbox');
  if (found.length === 0) throw new Error(`No select named ${String(label)}`);
  return found[0];
}

/**
 * Picks an option of the Select or MultiSelect with this accessible name (opens it first), matching the option's
 * label. A Select closes after the pick; a MultiSelect stays open (see {@link closeSelect}).
 */
export async function chooseOption(label: Matcher, optionText: Matcher): Promise<void> {
  const trigger = selectTrigger(label);
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  const list = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
  if (!list) throw new Error(`The select ${String(label)} did not open`);
  const option = within(list).getAllByRole('option').find(o => matches(o.querySelector('[data-option-label]')?.textContent ?? o.textContent ?? '', optionText));
  if (!option) throw new Error(`No option ${String(optionText)} in ${String(label)}`);
  fireEvent.click(option);
  await act(async () => {});
}

/** Closes an open Select or MultiSelect with Escape (the first press clears its search text, if any). */
export async function closeSelect(label: Matcher): Promise<void> {
  const trigger = selectTrigger(label);
  for (let n = 0; n < 2 && trigger.getAttribute('aria-expanded') === 'true'; n++) {
    fireEvent.keyDown(document.activeElement ?? trigger, { key: 'Escape' });
  }
  await act(async () => {});
}

/** Picks several options of a MultiSelect, then closes it. */
export async function chooseOptions(label: Matcher, optionTexts: readonly Matcher[]): Promise<void> {
  for (const text of optionTexts) await chooseOption(label, text);
  await closeSelect(label);
}

/** The shown selection of a Select (its label) or MultiSelect (its chips), in display order. */
export function selectedText(label: Matcher): string[] {
  const root = selectTrigger(label).closest('[data-select-root]');
  return Array.from(root?.querySelectorAll('[data-select-value]') ?? []).map(el => el.textContent ?? '');
}

/**
 * A stand-in for the kit's `CodeEditor` in tests of pages that use it (CodeMirror is covered by the kit's own tests): a
 * text area with the editor's name, text and read-only state; the language, errors, schema and reveal position show as `data-*`. Ctrl/Meta+Enter
 * calls `onRun`, Ctrl/Meta+Shift+Enter `onRunStatement`, a selection calls `selection`, and `insertRef` works on the text area.
 * `vi.mock('@qodalis/console-kit', async orig => ({ ...(await orig<typeof import('@qodalis/console-kit')>()), CodeEditor: PlainCodeEditor }))`
 */
export function PlainCodeEditor(props: CodeEditorProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(props.insertRef, () => ({
    insert(text: string, select?: { from: number; to: number }) {
      const el = area.current;
      if (!el) return;
      const next = el.value.slice(0, el.selectionStart) + text + el.value.slice(el.selectionEnd);
      const start = el.selectionStart;
      const caret = start + text.length;
      props.onChange(next);
      // The text area is controlled: the caret goes where the new text ends (or the asked part is selected) once React has written it
      queueMicrotask(() => area.current?.setSelectionRange(select ? start + select.from : caret, select ? start + select.to : caret));
      el.focus();
    },
    format: (next: string) => props.onChange(next),
    cursor: () => area.current?.selectionEnd ?? 0,
    focus: () => area.current?.focus(),
    select(from: number, to: number) {
      area.current?.focus();
      area.current?.setSelectionRange(from, to);
    },
  }));
  return (
    <textarea
      ref={area}
      aria-label={props.label}
      value={props.value}
      readOnly={props.readOnly}
      placeholder={props.placeholder}
      data-language={props.language}
      data-errors={JSON.stringify(props.errors ?? [])}
      data-has-schema={props.schema ? 'true' : 'false'}
      data-reveal={props.revealLine ? `${props.revealLine.line}:${props.revealLine.column}:${props.revealLine.key}` : undefined}
      onChange={e => props.onChange(e.target.value)}
      onSelect={props.selection ? e => props.selection!(e.currentTarget.value.slice(e.currentTarget.selectionStart, e.currentTarget.selectionEnd)) : undefined}
      onKeyDown={e => {
        if (e.key === 's' && (e.ctrlKey || e.metaKey) && props.onSave) {
          e.preventDefault();
          props.onSave();
          return;
        }
        if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
        const run = e.shiftKey ? props.onRunStatement : props.onRun;
        if (!run) return;
        e.preventDefault();
        run();
      }}
    />
  );
}
