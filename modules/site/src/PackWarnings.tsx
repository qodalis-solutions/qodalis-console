import type { PackWarning, Site } from './api';
import { useI18n } from './i18n';

const CODES = ['pack_needs_origin'] as const;

/** The code of a publish warning that arrives as a string with a `code:` prefix (`pack_needs_origin: …`), or null for any other text. */
export function packWarningCode(text: string): string | null {
  const code = /^([a-z][a-z0-9_]*):\s/.exec(text)?.[1];
  return code && (CODES as readonly string[]).includes(code) ? code : null;
}

/** The params of a coded publish warning, read back from the server's text: `The block <block type> (<pack id>) cannot load its data on this page while the script of the theme "<theme id>" is sandboxed; …`. */
function paramsOf(text: string): PackWarning['params'] | null {
  const m = /^[a-z][a-z0-9_]*: The block (\S+) \(([^)]+)\) cannot load its data on this page while the script of the theme "([^"]+)" is sandboxed/.exec(text);
  return m ? { block: m[1], pack: m[2], theme: m[3] } : null;
}

/** The sentence of a pack warning (`site.packWarning.*`), or null when the code is not known (the caller shows the text as it came). */
export function usePackWarningText() {
  const { t } = useI18n();
  return (w: PackWarning): string | null => w.code === 'pack_needs_origin'
    ? t('site.packWarning.needsOrigin', { block: w.params?.block ?? '?', pack: w.params?.pack ?? '', theme: w.params?.theme ?? '?' })
    : null;
}

/** A coded publish warning in plain words: the translated sentence when the code is known and its names can be read, else the text as it is. */
export function usePublishWarningText() {
  const text = usePackWarningText();
  return (raw: string): string => {
    const code = packWarningCode(raw);
    if (!code) return raw;
    const params = paramsOf(raw);
    return params ? text({ code, params }) ?? raw : raw;
  };
}

/** One warning line per block of a pack that cannot load its data while the theme's script is sandboxed (the server's `packWarnings`); nothing when there are none. */
export default function PackWarnings({ site, className = '' }: { site: Pick<Site, 'packWarnings'>; className?: string }) {
  const text = usePackWarningText();
  const lines = (site.packWarnings ?? []).map((w): [PackWarning, string | null] => [w, text(w)]).filter((x): x is [PackWarning, string] => x[1] !== null);
  if (lines.length === 0) return null;
  return (
    <ul role="note" data-testid="pack-warnings" className={`space-y-1 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning ${className}`}>
      {lines.map(([w, line], i) => <li key={`${w.code}:${w.params?.block}:${i}`}>{line}</li>)}
    </ul>
  );
}
