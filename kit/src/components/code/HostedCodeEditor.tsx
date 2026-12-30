import { useEffect, useRef } from 'react';
import { useKitLocale, useKitText } from '../../i18n/text';
import { codeEditorHost, type HostedHandle } from './host';
import type { CodeEditorProps } from './CodeEditor';
import type { HostedDiffProps, HostedEditorProps } from './host';

/** Mounts the Console shell's editor (or diff) into an element of the module; plain text when no shell provides one. */
function useHosted<P>(kind: 'mountEditor' | 'mountDiff', props: P): { ref: React.RefObject<HTMLDivElement>; available: boolean } {
  const ref = useRef<HTMLDivElement>(null);
  const locale = useKitLocale();
  const host = codeEditorHost();
  const handle = useRef<HostedHandle<P> | undefined>(undefined);
  const latest = useRef({ props, locale });
  useEffect(() => { latest.current = { props, locale }; });
  useEffect(() => {
    if (!host || !ref.current) return;
    handle.current = (host[kind] as unknown as (e: HTMLElement, p: P, o: { locale: string }) => HostedHandle<P>)(ref.current, latest.current.props, { locale: latest.current.locale });
    return () => { handle.current?.destroy(); handle.current = undefined; };
  }, [host, kind]);
  useEffect(() => { handle.current?.update(props, { locale }); });
  return { ref, available: !!host };
}

/** The kit's `CodeEditor` inside a module build: the editor itself lives in the Console shell (one download for every page). */
export function HostedCodeEditor(props: CodeEditorProps) {
  const { t } = useKitText();
  const { ref, available } = useHosted('mountEditor', props as unknown as HostedEditorProps);
  if (!available) {
    return (
      <div className="w-full flex flex-col gap-1">
        <p className="text-xs text-subtle">{t('editorUnavailable')}</p>
        <textarea
          aria-label={props.label}
          value={props.value}
          readOnly={props.readOnly}
          placeholder={props.placeholder}
          onChange={event => props.onChange(event.target.value)}
          onKeyDown={event => {
            if (props.onSave && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); props.onSave(); }
          }}
          style={{ minHeight: props.minHeight ?? '14rem' }}
          className="w-full rounded-lg border border-field-border bg-field p-2 font-mono text-sm"
        />
      </div>
    );
  }
  return <div ref={ref} className="w-full" style={props.fill ? { height: '100%' } : undefined} />;
}

/** The comparison of two texts, mounted from the shell the same way. */
export function HostedDiffView(props: HostedDiffProps) {
  const { t } = useKitText();
  const { ref, available } = useHosted('mountDiff', props);
  if (!available) {
    return (
      <div className="grid gap-2 sm:grid-cols-2">
        <p className="text-xs text-subtle sm:col-span-2">{t('editorUnavailable')}</p>
        {[[props.originalLabel, props.original], [props.modifiedLabel, props.modified]].map(([label, text]) => (
          <textarea key={label} aria-label={label} readOnly value={text} className="min-h-40 w-full rounded-lg border border-field-border bg-field p-2 font-mono text-sm" />
        ))}
      </div>
    );
  }
  return <div ref={ref} />;
}
