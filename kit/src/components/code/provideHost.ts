import { provideCodeEditorHost, type CodeEditorHost, type HostedHandle } from './host';

/**
 * Provides the code editor to modules, loading it (CodeMirror: its own chunk) when the first one mounts one. Called by the
 * Console shell at startup; modules never call it, so a module build does not include the editor.
 */
export function provideLazyCodeEditorHost(): void {
  let loaded: Promise<CodeEditorHost> | undefined;
  const load = () => (loaded ??= import('./hostImpl').then(m => m.createCodeEditorHost()));
  const lazy = (kind: 'mountEditor' | 'mountDiff'): CodeEditorHost['mountEditor'] & CodeEditorHost['mountDiff'] =>
    ((element: HTMLElement, props: never, options: never) => {
      let handle: HostedHandle<never> | undefined;
      let latest = { props, options };
      let destroyed = false;
      void load().then(host => {
        if (destroyed) return;
        handle = (host[kind] as (e: HTMLElement, p: never, o: never) => HostedHandle<never>)(element, latest.props, latest.options);
      });
      return {
        update: (p: never, o: never) => { latest = { props: p, options: o }; handle?.update(p, o); },
        destroy: () => { destroyed = true; handle?.destroy(); },
      };
    }) as never;
  provideCodeEditorHost({ mountEditor: lazy('mountEditor'), mountDiff: lazy('mountDiff') });
}
