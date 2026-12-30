import type { ActionSuccess, Recipe, RecipeField, RecipeNeed } from './actionsApi';

/** The value of a field as the form holds it (text); a `mapping` is written one `column = field` per line. */
export type ParamText = Record<string, string>;

export const mappingText = (value: unknown): string => (value && typeof value === 'object' ? Object.entries(value as Record<string, string>).map(([k, v]) => `${k} = ${v}`).join('\n') : '');
export function parseMapping(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const m = /^\s*([^=\s][^=]*?)\s*=\s*(\S.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

/** The starting text of every field of a recipe: the saved value, else its default. */
export function paramsText(recipe: Recipe, saved: Record<string, unknown> = {}): ParamText {
  return Object.fromEntries(recipe.fields.map(f => {
    const v = saved[f.name] ?? f.default;
    return [f.name, f.type === 'mapping' ? mappingText(v) : typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v)];
  }));
}

/** The `params` the server takes: empty optional fields are left out, a mapping is an object. */
export function paramsOf(recipe: Recipe, text: ParamText): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of recipe.fields) {
    const v = (text[f.name] ?? '').trim();
    if (v === '') continue;
    out[f.name] = f.type === 'mapping' ? parseMapping(v) : v;
  }
  return out;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** What stops a recipe field from being accepted, as a key the dialog translates (null: fine). */
export function fieldProblem(field: RecipeField, text: string): 'required' | 'email' | 'url' | 'mapping' | null {
  const v = text.trim();
  if (v === '') return field.required ? 'required' : null;
  if (field.type === 'email' && !EMAIL.test(v)) return 'email';
  if (field.type === 'url' && !/^https?:\/\/[^\s]+$/i.test(v)) return 'url';
  if (field.type === 'mapping' && Object.keys(parseMapping(v)).length === 0) return 'mapping';
  return null;
}

/** The needs of a recipe that are not met: a plugin that is not installed, or one the person may not use. */
export const unmetNeeds = (recipe: Recipe): RecipeNeed[] => recipe.needs.filter(n => !n.installed || n.allowed === false);

export type AfterKind = 'none' | 'message' | 'page';
export function successOf(kind: AfterKind, text: string, pageId: string): ActionSuccess | undefined {
  if (kind === 'message' && text.trim()) return { type: 'message', text: text.trim() };
  if (kind === 'page' && pageId) return { type: 'page', pageId };
  return undefined;
}
export function afterOf(success: ActionSuccess | undefined): { kind: AfterKind; text: string; pageId: string } {
  return success?.type === 'message' ? { kind: 'message', text: success.text, pageId: '' } : success?.type === 'page' ? { kind: 'page', text: '', pageId: success.pageId } : { kind: 'none', text: '', pageId: '' };
}
