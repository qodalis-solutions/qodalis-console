import type { ConsoleExtension } from '@qodalis/console-kit';
import { ensureRuntime } from '../../runtime/loadRuntime';

/**
 * Imports an extension's entry and returns its `ConsoleExtension` (the default export, or a named `extension`).
 * The shared runtime (React and the kit, for modules built for it) is provided before the import. A retry (`attempt` > 0) asks for a fresh copy: the browser keeps a failed import's result for the same URL.
 */
export async function loadExtension(entry: string, attempt = 0): Promise<ConsoleExtension> {
  await ensureRuntime();
  const url = attempt > 0 ? `${entry}${entry.includes('?') ? '&' : '?'}retry=${attempt}` : entry;
  const module = (await import(/* @vite-ignore */ url)) as { default?: unknown; extension?: unknown };
  const extension = (module.default ?? module.extension) as Partial<ConsoleExtension> | undefined;
  if (!extension || typeof extension.mount !== 'function') {
    throw new Error('The module exports no extension: a default export (or `extension`) with mount()');
  }
  return extension as ConsoleExtension;
}

/** Adds the extension's stylesheets to the page, once each (they stay for later visits). */
export function injectStyles(styles: readonly string[] | undefined, doc: Document = document): void {
  for (const href of styles ?? []) {
    const present = [...doc.querySelectorAll<HTMLLinkElement>('link[data-qd-extension-style]')].some(
      link => link.dataset.qdExtensionStyle === href,
    );
    if (present) continue;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.qdExtensionStyle = href;
    doc.head.appendChild(link);
  }
}
