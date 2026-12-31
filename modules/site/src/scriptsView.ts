import { MAX_SITE_SCRIPT_CODE, MAX_SITE_SCRIPTS, validateSiteScripts, type SiteScript, type SiteScriptPreset } from '@qodalis/site-engine';

export { MAX_SITE_SCRIPTS };
export const CATEGORIES = ['analytics', 'marketing', 'preferences'] as const;
export type Pages = SiteScript['pages'];
export type PagesMode = 'all' | 'only' | 'except';

/** The form of one script: flat, as typed (the engine's `SiteScript` is built from it and checked with `validateSiteScripts`). */
export type ScriptForm = {
  name: string;
  enabled: boolean;
  placement: SiteScript['placement'];
  consent: SiteScript['consent'];
  pagesMode: PagesMode;
  pageIds: string[];
  /** `external`. */
  src: string;
  async: boolean;
  defer: boolean;
  module: boolean;
  crossorigin: string;
  integrity: string;
  /** `code`. */
  code: string;
  /** `preset`. */
  values: Record<string, string>;
};

/** The attributes a person cannot set in the form (`data-*`): kept as they are when a script is edited. */
const keptAttributes = (script: SiteScript | null): Record<string, string | true> =>
  Object.fromEntries(Object.entries(script?.attributes ?? {}).filter(([k]) => !['async', 'defer', 'type', 'crossorigin', 'integrity'].includes(k)));

export function pagesModeOf(pages: Pages): PagesMode {
  return pages === 'all' ? 'all' : 'only' in pages ? 'only' : 'except';
}

export function formFrom(script: SiteScript, preset?: SiteScriptPreset): ScriptForm {
  const a = script.attributes ?? {};
  return {
    name: script.name, enabled: script.enabled, placement: script.placement, consent: script.consent,
    pagesMode: pagesModeOf(script.pages), pageIds: script.pages === 'all' ? [] : 'only' in script.pages ? [...script.pages.only] : [...script.pages.except],
    src: script.src ?? '', async: a.async === true, defer: a.defer === true, module: a.type === 'module', crossorigin: typeof a.crossorigin === 'string' ? a.crossorigin : '', integrity: typeof a.integrity === 'string' ? a.integrity : '',
    code: script.code ?? '',
    values: Object.fromEntries((preset?.values ?? []).map(v => [v.name, script.values?.[v.name] ?? ''])),
  };
}

/** The script a form describes (the `id` and `kind` of the script being edited, or of the new one). */
export function scriptFrom(base: Pick<SiteScript, 'id' | 'kind' | 'preset'> & { attributes?: SiteScript['attributes'] }, f: ScriptForm): SiteScript {
  const out: SiteScript = {
    id: base.id, name: f.name.trim(), enabled: f.enabled, kind: base.kind, placement: f.placement, consent: f.consent,
    pages: f.pagesMode === 'all' ? 'all' : f.pagesMode === 'only' ? { only: f.pageIds } : { except: f.pageIds },
  };
  if (base.kind === 'preset') {
    out.preset = base.preset;
    out.values = Object.fromEntries(Object.entries(f.values).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, v.trim()]));
  } else if (base.kind === 'external') {
    out.src = f.src.trim();
    const attributes: Record<string, string | true> = { ...keptAttributes({ attributes: base.attributes } as SiteScript) };
    if (f.async) attributes.async = true;
    if (f.defer) attributes.defer = true;
    if (f.module) attributes.type = 'module';
    if (f.crossorigin) attributes.crossorigin = f.crossorigin;
    if (f.integrity.trim()) attributes.integrity = f.integrity.trim();
    if (Object.keys(attributes).length > 0) out.attributes = attributes;
  } else {
    out.code = f.code;
  }
  return out;
}

/** A new script of a kind (a preset's own values empty, its usual consent and `head`), with an id not used in `existing`. */
export function newScript(kind: SiteScript['kind'], existing: readonly SiteScript[], preset?: SiteScriptPreset): SiteScript {
  const used = new Set(existing.map(s => s.id));
  let n = existing.length + 1;
  while (used.has(`s${n}`)) n++;
  const base = { id: `s${n}`, enabled: true, pages: 'all' as const };
  if (kind === 'preset' && preset) return { ...base, name: preset.label, kind, preset: preset.id, values: {}, placement: 'head', consent: preset.suggestedConsent };
  if (kind === 'external') return { ...base, name: '', kind, src: '', placement: 'head', consent: 'none' };
  return { ...base, name: '', kind: 'code', code: '', placement: 'bodyEnd', consent: 'none' };
}

export interface ScriptIssue { path: string; code: string; message: string }

/** The problems of a list of scripts (the engine's check, which the server runs again), by script index (-1: the list itself). */
export function scriptIssues(scripts: readonly SiteScript[], pageIds: Iterable<string>): Map<number, ScriptIssue[]> {
  const out = new Map<number, ScriptIssue[]>();
  for (const e of validateSiteScripts(scripts, { pageIds })) {
    const m = /^scripts\[(\d+)\]/.exec(e.path);
    const at = m ? Number(m[1]) : -1;
    out.set(at, [...(out.get(at) ?? []), e]);
  }
  return out;
}

/** Which field of the form a problem belongs to (the first message per field is shown under it). */
export function fieldOf(path: string): keyof ScriptForm | null {
  const rest = path.replace(/^scripts\[\d+\]\.?/, '');
  if (rest === 'name') return 'name';
  if (rest === 'src') return 'src';
  if (rest === 'code') return 'code';
  if (rest === 'placement') return 'placement';
  if (rest === 'consent') return 'consent';
  if (rest === 'pages') return 'pageIds';
  if (rest.startsWith('values')) return 'values';
  if (rest === 'attributes.integrity') return 'integrity';
  if (rest.startsWith('attributes')) return 'crossorigin';
  return null;
}

/** Whether any script of the list has a consent category (then the banner texts are asked). */
export const needsConsentTexts = (scripts: readonly SiteScript[]): boolean => scripts.some(s => s.consent !== 'none');

/** A short account of where a script runs, for the list. */
export function pagesSummary(pages: Pages): { mode: PagesMode; count: number } {
  return pages === 'all' ? { mode: 'all', count: 0 } : 'only' in pages ? { mode: 'only', count: pages.only.length } : { mode: 'except', count: pages.except.length };
}

const PROBLEM_CODES = [
  'invalid_script_name', 'invalid_src', 'invalid_code', 'code_too_large', 'invalid_integrity', 'invalid_script_attribute', 'unknown_page', 'invalid_pages', 'missing_preset_value', 'invalid_preset_value',
  'unknown_preset_value', 'unknown_preset', 'invalid_script_id', 'duplicate_script_id', 'too_many_scripts', 'invalid_consent', 'invalid_placement', 'invalid_kind', 'unexpected_field', 'invalid_type', 'invalid_script',
] as const;

/**
 * The message (`site.scripts.problem.<code>`, with its values) for a finding of the engine's check, by its stable `code`; null for a code this Console has no text for
 * (the caller shows the engine's own message then). `preset` gives the label and the example of the value a preset finding names.
 */
export function problemMessage(issue: { path: string; code: string }, preset?: SiteScriptPreset | null): { key: `site.scripts.problem.${(typeof PROBLEM_CODES)[number]}`; params: Record<string, string | number> } | null {
  if (!(PROBLEM_CODES as readonly string[]).includes(issue.code)) return null;
  const code = issue.code as (typeof PROBLEM_CODES)[number];
  const name = /\.values\.([^.]+)$/.exec(issue.path)?.[1];
  const value = preset?.values.find(v => v.name === name);
  return { key: `site.scripts.problem.${code}`, params: { kb: MAX_SITE_SCRIPT_CODE / 1024, max: MAX_SITE_SCRIPTS, label: value?.label ?? name ?? '', example: value?.example ?? '' } };
}
