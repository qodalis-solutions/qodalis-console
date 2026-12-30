import type { Ref } from 'react';

/**
 * The code editor is big (CodeMirror and its language packs), and every Console module is one self-contained file, so a module
 * must not carry it. The Console shell owns it: it loads CodeMirror once, on first use, and gives modules a way to mount an
 * editor into an element of theirs (its own React root, so the two React copies never meet). The kit's `CodeEditor` and
 * `DiffView` in a module build are thin proxies over this; without a host they fall back to plain text.
 */
export interface HostedHandle<P> {
  /** New props for the mounted editor. */
  update(props: P, options: HostedOptions): void;
  destroy(): void;
}

export interface HostedOptions {
  /** The kit's language (the module's own), for the editor's built-in texts. */
  locale: string;
}

export interface CodeEditorHost {
  mountEditor(element: HTMLElement, props: HostedEditorProps, options: HostedOptions): HostedHandle<HostedEditorProps>;
  mountDiff(element: HTMLElement, props: HostedDiffProps, options: HostedOptions): HostedHandle<HostedDiffProps>;
}

/** `CodeEditorProps` as the host takes them (the component's props: see `CodeEditor`). */
export type HostedEditorProps = Record<string, unknown> & { insertRef?: Ref<unknown> };

export interface HostedDiffProps {
  original: string;
  modified: string;
  language: string;
  originalLabel: string;
  modifiedLabel: string;
}

const KEY = Symbol.for('qodalis.console.codeEditorHost');

/** The shell calls this once at startup. */
export function provideCodeEditorHost(host: CodeEditorHost): void {
  (globalThis as Record<symbol, unknown>)[KEY] = host;
}

/** The host the Console provides, if any (a module opened outside a Console has none). */
export function codeEditorHost(): CodeEditorHost | undefined {
  return (globalThis as Record<symbol, unknown>)[KEY] as CodeEditorHost | undefined;
}
