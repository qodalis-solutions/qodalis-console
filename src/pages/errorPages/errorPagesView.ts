import type { MessageKey, MessageParams } from '../../i18n';

/** The four pages of the server, by HTTP status; `setting` is the key in section `errorPages` of the `console` settings. */
export const ERROR_PAGE_KINDS = [
  { status: 404, setting: 'notFound' },
  { status: 403, setting: 'noAccess' },
  { status: 500, setting: 'serverError' },
  { status: 503, setting: 'maintenancePage' },
] as const;

export type ErrorPageKind = (typeof ERROR_PAGE_KINDS)[number];
export type ErrorPageSetting = ErrorPageKind['setting'];

/** The most a page may hold: 256 KB of UTF-8. */
export const ERROR_PAGE_MAX_BYTES = 256 * 1024;

/** The sample values the preview fills the tokens with. */
export const SAMPLE_TOKENS: Readonly<Record<string, string>> = {
  path: '/old/address',
  status: '404',
  serverName: 'Qodalis Server',
  homeUrl: '/',
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' })[c] as string);

/** What the server does: the four tokens filled in one pass, HTML-escaped; other `{{…}}` stay as they are. */
export function fillTokens(html: string, values: Readonly<Record<string, string>>): string {
  return html.replace(/\{\{(path|status|serverName|homeUrl)\}\}/g, (_m, key: string) => escapeHtml(values[key] ?? ''));
}

/** The preview document of a page: the sample values, with the status of the page shown. */
export function previewDocument(html: string, status: number): string {
  return fillTokens(html, { ...SAMPLE_TOKENS, status: String(status) });
}

/** The size of the text in UTF-8 bytes, as the server counts it. */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** What makes the server refuse a page; the same checks as the server, so the editor tells before Save. */
export type PageProblem = 'tooLarge' | 'script' | 'iframe' | 'object' | 'embed' | 'base' | 'httpEquiv' | 'handler';

/** The first problem of a page, or null. Mirrors the server's refusals (size, five tags, `http-equiv`, `on…=` in a start tag). */
export function pageProblem(html: string): PageProblem | null {
  if (byteLength(html) > ERROR_PAGE_MAX_BYTES) return 'tooLarge';
  const tag = /<\s*\/?\s*(script|iframe|object|embed|base)\b/i.exec(html);
  if (tag) return tag[1].toLowerCase() as PageProblem;
  if (/http-equiv/i.test(html)) return 'httpEquiv';
  for (const m of html.matchAll(/<[a-zA-Z](?:"[^"]*"|'[^']*'|[^>"'])*>/g)) {
    if (/[\s"'/]on[a-z]+\s*=/i.exec(m[0].slice(1))) return 'handler';
  }
  return null;
}

/** The message that says a problem in plain words, with its parameters. */
export function problemMessage(problem: PageProblem): { key: MessageKey; params?: MessageParams } {
  switch (problem) {
    case 'tooLarge': return { key: 'errorPages.problemTooLarge' };
    case 'httpEquiv': return { key: 'errorPages.problemHttpEquiv' };
    case 'handler': return { key: 'errorPages.problemHandler' };
    default: return { key: 'errorPages.problemTag', params: { tag: `<${problem}>` } };
  }
}

/**
 * The server's refusal of a key (400 `validation failed`, the text of that key) in plain words: the server says
 * `must be at most 256 KB`, `must not contain <script>`, `must not use http-equiv`, `must not contain event handler
 * attributes (on...)` or `must be text`.
 */
export function refusalMessage(text: string): { key: MessageKey; params?: MessageParams } {
  if (/256 KB/i.test(text)) return { key: 'errorPages.problemTooLarge' };
  const tag = /<(script|iframe|object|embed|base)>/i.exec(text);
  if (tag) return { key: 'errorPages.problemTag', params: { tag: `<${tag[1].toLowerCase()}>` } };
  if (/http-equiv/i.test(text)) return { key: 'errorPages.problemHttpEquiv' };
  if (/event handler/i.test(text)) return { key: 'errorPages.problemHandler' };
  if (/must be text/i.test(text)) return { key: 'errorPages.problemNotText' };
  return { key: 'errorPages.problemOther', params: { reason: text } };
}
