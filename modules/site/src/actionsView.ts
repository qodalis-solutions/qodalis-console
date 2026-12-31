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

/** What each choice of an event recipe's `do` field asks (the server requires the ones marked): the fields of the other choices are not shown and not sent. */
export const EFFECT_FIELDS: Record<string, readonly string[]> = { 'email-me': ['to', 'subject'], 'notify-me': ['message'], 'create-task': ['project', 'title'] };
export const EFFECT_REQUIRED: Record<string, readonly string[]> = { 'email-me': ['to'], 'notify-me': [], 'create-task': ['project', 'title'] };

const hasChoice = (recipe: Recipe) => recipe.fields.some(f => f.name === 'do' && f.type === 'select');

/** The fields to show for the values so far: all of them, or for a recipe with a `do` choice the choice and the fields of the chosen effect. */
export function visibleFields(recipe: Recipe, text: ParamText): RecipeField[] {
  if (!hasChoice(recipe)) return recipe.fields;
  const chosen = text.do || 'notify-me';
  const wanted = EFFECT_FIELDS[chosen] ?? [];
  return recipe.fields.filter(f => f.name === 'do' || wanted.includes(f.name));
}

/** What stops a field of the recipe, for the values so far (the effect's own required fields count, whatever the list says). */
export function problemOf(recipe: Recipe, field: RecipeField, text: ParamText): ReturnType<typeof fieldProblem> {
  const required = hasChoice(recipe) && field.name !== 'do' ? (EFFECT_REQUIRED[text.do || 'notify-me'] ?? []).includes(field.name) : field.required;
  return fieldProblem({ ...field, required }, text[field.name] ?? '');
}

/** The `params` the server takes: empty optional fields are left out, a mapping is an object. */
export function paramsOf(recipe: Recipe, text: ParamText): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of visibleFields(recipe, text)) {
    const v = (text[f.name] ?? '').trim();
    if (v === '') continue;
    out[f.name] = f.type === 'mapping' ? parseMapping(v) : v;
  }
  return out;
}

/** The fields that may hold placeholders (the visitor's name, the page...). */
export const PLACEHOLDER_FIELDS: readonly string[] = ['subject', 'message', 'title'];
export const MAX_ADDRESSES = 5;
const REFUSED_KEYS = {
  origin: 'site.actions.refused.origin',
  too_fast: 'site.actions.refused.too_fast',
  invalid_field: 'site.actions.refused.invalid_field',
  flow_unavailable: 'site.actions.refused.flow_unavailable',
  limit_visitor: 'site.actions.refused.limit_visitor',
  limit_site: 'site.actions.refused.limit_site',
  spam: 'site.actions.refused.spam',
} as const;
/** The translation key of why a press was refused (the server's reason code), a general one for any other. */
export const refusedKey = (reason: string | null | undefined) => REFUSED_KEYS[reason as keyof typeof REFUSED_KEYS] ?? ('site.actions.refused.other' as const);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** What stops a recipe field from being accepted, as a key the dialog translates (null: fine). */
export function fieldProblem(field: RecipeField, text: string): 'required' | 'email' | 'emails' | 'https' | 'placeholder' | 'mapping' | null {
  const v = text.trim();
  if (v === '') return field.required ? 'required' : null;
  // only a subject, a message and a title may hold placeholders: everything else is a literal value or a plain pick
  if (field.type !== 'mapping' && !PLACEHOLDER_FIELDS.includes(field.name) && /\{\{|\{%/.test(v)) return 'placeholder';
  if (field.type === 'email') {
    // one to five literal addresses
    const list = v.split(/[,;\s]+/).filter(Boolean);
    if (list.some(a => !EMAIL.test(a))) return 'email';
    if (list.length > MAX_ADDRESSES) return 'emails';
  }
  if (field.type === 'url' && !/^https:\/\/[^\s]+$/i.test(v)) return 'https';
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

/**
 * The label of the button a link field belongs to, to name its action after: the link `primaryLink` goes with `primaryLabel`, `items[1].link` with `items[1].label`, `rowAction` with
 * `rowActionLabel`; any other link field falls back to a `label` beside it. Null when there is none (the server then names the action itself).
 */
export function buttonLabelFor(settings: Readonly<Record<string, unknown>>, fieldPath: string): string | null {
  const parts = fieldPath.split(/[.[\]]+/).filter(Boolean);
  const name = parts.pop();
  if (!name) return null;
  let at: unknown = settings;
  for (const part of parts) {
    at = at && typeof at === 'object' ? (at as Record<string, unknown>)[part] : undefined;
  }
  if (!at || typeof at !== 'object') return null;
  const own = at as Record<string, unknown>;
  const candidates = [name.endsWith('Link') ? `${name.slice(0, -4)}Label` : '', name === 'link' ? 'label' : '', `${name}Label`, 'label'].filter(Boolean);
  for (const key of candidates) {
    const v = own[key];
    if (typeof v === 'string' && v.trim() !== '') return [...v.trim()].slice(0, 80).join('');
  }
  return null;
}

/** What each recipe is drawn with in the chooser and in the Flows table. */
export const RECIPE_ICONS = { 'email-me': 'mail', 'notify-me': 'bell', 'create-task': 'check', 'call-url': 'external', 'run-flow': 'flows', 'add-row': 'data' } as const;
export const recipeIcon = (id: string) => (RECIPE_ICONS as Record<string, 'mail' | 'bell' | 'check' | 'external' | 'flows' | 'data'>)[id] ?? 'flows';

/** The effect of a recipe as the end of a sentence ("notify me in the Console"), from the values typed so far; placeholders for what is still empty. */
export function recipeThenKey(recipeId: string, params: Record<string, string>): { key: string; params: Record<string, string> } {
  const id = recipeId === 'email-me' || recipeId === 'notify-me' || recipeId === 'create-task' || recipeId === 'call-url' || recipeId === 'run-flow' || recipeId === 'add-row' ? recipeId : params.do || 'notify-me';
  const v = (name: string, fallback: string) => (params[name] ?? '').trim() || fallback;
  return {
    key: `site.sentence.then.${['email-me', 'notify-me', 'create-task', 'call-url', 'run-flow', 'add-row'].includes(id) ? id : 'other'}`,
    params: { to: v('to', '…'), title: v('title', '…'), project: v('project', '…'), url: v('url', '…'), flow: v('flow', '…'), table: v('table', '…') },
  };
}

/** Action links in a document that name no action yet (`{ type: 'action', placeholder }`): the buttons shown disabled. */
export function countPlaceholderActions(value: unknown): number {
  if (Array.isArray(value)) return value.reduce<number>((n, v) => n + countPlaceholderActions(v), 0);
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (o.type === 'action') return typeof o.placeholder === 'string' && !('actionId' in o) ? 1 : 0;
    return Object.values(o).reduce<number>((n, v) => n + countPlaceholderActions(v), 0);
  }
  return 0;
}
