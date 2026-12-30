import { createRoot } from 'react-dom/client';
import { KitProvider } from '../../i18n/text';
import DiffViewImpl from '../../files/DiffViewImpl';
import CodeEditor, { type CodeEditorProps } from './CodeEditor';
import type { CodeEditorHost, HostedDiffProps, HostedOptions } from './host';

/** The real implementation of the host: CodeMirror in the shell's own React root per mounted editor. Loaded lazily by `provideLazyCodeEditorHost`. */
export function createCodeEditorHost(): CodeEditorHost {
  return {
    mountEditor(element, props, options) {
      const root = createRoot(element);
      const render = (p: typeof props, o: HostedOptions) => root.render(<KitProvider locale={o.locale}><CodeEditor {...(p as unknown as CodeEditorProps)} /></KitProvider>);
      render(props, options);
      return { update: render, destroy: () => void Promise.resolve().then(() => root.unmount()) };
    },
    mountDiff(element, props, options) {
      const root = createRoot(element);
      const render = (p: HostedDiffProps, o: HostedOptions) => root.render(<KitProvider locale={o.locale}><DiffViewImpl {...(p as unknown as React.ComponentProps<typeof DiffViewImpl>)} /></KitProvider>);
      render(props, options);
      return { update: render, destroy: () => void Promise.resolve().then(() => root.unmount()) };
    },
  };
}
