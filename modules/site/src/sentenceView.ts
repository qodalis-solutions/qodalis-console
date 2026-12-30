import type { Automation } from './actionsApi';
import type { MessageKey } from './i18n';

/** A piece of a sentence: the names in it (a button, a page, a form) are `strong`. */
export interface Part {
  text: string;
  strong?: boolean;
}

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

const OPEN = '\u0001';
const CLOSE = '\u0002';
const mark = (name: string) => `${OPEN}${name}${CLOSE}`;

/** Splits a translated text whose names were wrapped by `mark` into parts. */
export function partsOf(text: string): Part[] {
  const out: Part[] = [];
  let rest = text;
  while (rest.length > 0) {
    const open = rest.indexOf(OPEN);
    if (open < 0) {
      out.push({ text: rest });
      break;
    }
    if (open > 0) out.push({ text: rest.slice(0, open) });
    const close = rest.indexOf(CLOSE, open);
    if (close < 0) {
      out.push({ text: rest.slice(open + 1) });
      break;
    }
    out.push({ text: rest.slice(open + 1, close), strong: true });
    rest = rest.slice(close + 1);
  }
  return out;
}

export const plain = (parts: readonly Part[]) => parts.map(p => p.text).join('');

/** A server sentence that still holds template syntax (`{{ trigger.data.x }}`): each one becomes "…", never shown. */
export const withoutTemplates = (text: string) => text.replace(/\{\{[^}]*\}\}/g, '…').replace(/\{%[^}]*%\}/g, '…').replace(/…(\s*…)+/g, '…');

const pad = (n: number) => String(n).padStart(2, '0');
const int = (s: string) => (/^\d+$/.test(s) ? Number(s) : NaN);

/** A cron of one of the simple shapes in words ("Every Monday at 03:00"), or null for any other. `weekday(n)` is the name of day n (0 = Sunday) in the viewer's language. */
export function scheduleText(cron: string | undefined, t: T, weekday: (n: number) => string): string | null {
  const f = (cron ?? '').trim().split(/\s+/);
  if (f.length !== 5) return null;
  const [min, hour, dom, mon, dow] = f;
  if (mon !== '*') return null;
  const every = /^\*\/(\d+)$/.exec(min);
  if (every && hour === '*' && dom === '*' && dow === '*') return Number(every[1]) > 0 ? t('site.sentence.everyMinutes', { count: Number(every[1]) }) : null;
  const m = int(min);
  if (!(m >= 0 && m < 60)) return null;
  if (hour === '*' && dom === '*' && dow === '*') return m === 0 ? t('site.sentence.everyHour') : t('site.sentence.everyHourAt', { minute: pad(m) });
  const h = int(hour);
  if (!(h >= 0 && h < 24)) return null;
  const time = `${pad(h)}:${pad(m)}`;
  if (dom === '*' && dow === '*') return t('site.sentence.everyDay', { time });
  if (dom === '*' && /^[0-7]$/.test(dow)) return t('site.sentence.everyWeekday', { day: weekday(Number(dow) % 7), time });
  if (dow === '*' && /^\d{1,2}$/.test(dom) && int(dom) >= 1 && int(dom) <= 31) return t('site.sentence.everyMonthDay', { day: int(dom), time });
  return null;
}

/** The "when" half of a row as parts: composed from its kind and ids with the names emphasised; the server's label only when nothing here knows the kind. */
export function whenParts(a: Pick<Automation, 'kind' | 'when' | 'usedBy'>, t: T, weekday: (n: number) => string): Part[] {
  const w = a.when;
  const name = (value: string | undefined) => mark(value ?? '');
  switch (a.kind) {
    case 'action': {
      const button = name(w.label);
      if (a.usedBy.length === 0) return partsOf(t('site.sentence.actionNone', { button }));
      if (a.usedBy.length === 1) return partsOf(t('site.sentence.action', { button, page: name(a.usedBy[0].pageTitle || w.pageTitle) }));
      return partsOf(t('site.sentence.actionMany', { button, count: a.usedBy.length }));
    }
    case 'form':
      return w.formName ? partsOf(t('site.sentence.form', { form: name(w.formName) })) : [{ text: w.label }];
    case 'schedule': {
      const text = scheduleText(w.schedule, t, weekday);
      return [{ text: text ?? w.label }];
    }
    default: {
      switch (w.event) {
        case 'site:page-published': return [{ text: t('site.sentence.pagePublished') }];
        case 'site:published': return [{ text: t('site.sentence.published') }];
        case 'site:page-unpublished': return [{ text: t('site.sentence.pageUnpublished') }];
        case 'site:page-not-found': return [{ text: t('site.sentence.pageNotFound') }];
        case 'site:publish-failed': return [{ text: t('site.sentence.publishFailed') }];
        case 'site:media-added': return [{ text: t('site.sentence.mediaAdded') }];
        case 'site:submission-status-changed': return [{ text: t('site.sentence.submissionStatus') }];
        case 'site:action-pressed': {
          // the server's label is "Button pressed: <name>"
          const named = w.label.includes(': ') ? w.label.slice(w.label.lastIndexOf(': ') + 2).trim() : '';
          return named ? partsOf(t('site.sentence.buttonPressed', { button: name(named) })) : [{ text: t('site.sentence.aButtonPressed') }];
        }
        default: return [{ text: w.label }];
      }
    }
  }
}

/** The "then" half: the server's sentence without template syntax. */
export const thenText = (a: Pick<Automation, 'then'>) => withoutTemplates(a.then.text);

/** The whole sentence as plain text (for a label that names the row). */
export const sentenceText = (a: Pick<Automation, 'kind' | 'when' | 'usedBy' | 'then'>, t: T, weekday: (n: number) => string) => `${plain(whenParts(a, t, weekday))} → ${thenText(a)}`;
