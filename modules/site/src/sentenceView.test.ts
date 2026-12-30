import { describe, expect, it } from 'vitest';
import messages from './messages.en';
import { automation } from './test/actionsFake';
import { partsOf, plain, scheduleText, sentenceText, thenText, whenParts, withoutTemplates } from './sentenceView';

const t = (key: string, params: Record<string, string | number> = {}) => {
  const text = (messages as Record<string, string>)[key.replace(/^site\./, '')] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`));
};
const day = (n: number) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][n];
const when = (a: Parameters<typeof whenParts>[0]) => whenParts(a, t as never, day);
const strong = (parts: ReturnType<typeof whenParts>) => parts.filter(p => p.strong).map(p => p.text);

describe('partsOf', () => {
  it('marks the names', () => {
    expect(partsOf('a \u0001B\u0002 c')).toEqual([{ text: 'a ' }, { text: 'B', strong: true }, { text: ' c' }]);
    expect(partsOf('plain')).toEqual([{ text: 'plain' }]);
    expect(partsOf('open \u0001never closed')).toEqual([{ text: 'open ' }, { text: 'never closed' }]);
  });
});

describe('the sentence of a button', () => {
  const action = (usedBy: Array<{ pageId: string; pageTitle: string; blockId: string }>) => automation('x', { kind: 'action', when: { kind: 'action', label: 'Request a callback', actionId: 'a1' }, usedBy });
  it('names the button and the page', () => {
    const parts = when(action([{ pageId: 'p1', pageTitle: 'Callback', blockId: 'b' }]));
    expect(plain(parts)).toBe('When the button Request a callback on Callback is pressed');
    expect(strong(parts)).toEqual(['Request a callback', 'Callback']);
  });
  it('counts the pages when there are several, and says when there is none', () => {
    expect(plain(when(action([{ pageId: 'p1', pageTitle: 'A', blockId: 'b' }, { pageId: 'p2', pageTitle: 'B', blockId: 'c' }, { pageId: 'p3', pageTitle: 'C', blockId: 'd' }])))).toBe('When the button Request a callback on 3 pages is pressed');
    expect(plain(when(action([])))).toBe('When the button Request a callback is pressed (not on any page yet)');
  });
});

describe('the sentence of a form', () => {
  it('names the form, and falls back to the server label without its name', () => {
    const parts = when(automation('x', { kind: 'form', when: { kind: 'form', label: 'Contact is submitted', formId: 'f1', formName: 'Contact' } }));
    expect(plain(parts)).toBe('When the form Contact is submitted');
    expect(strong(parts)).toEqual(['Contact']);
    expect(plain(when(automation('x', { kind: 'form', when: { kind: 'form', label: 'A form is submitted' } })))).toBe('A form is submitted');
  });
});

describe('the sentence of an event', () => {
  const ev = (event: string, label = 'whatever') => when(automation('x', { kind: 'event', when: { kind: 'event', label, event }, usedBy: [] }));
  it('is composed from the event id', () => {
    expect(plain(ev('site:page-published'))).toBe('When a page is published');
    expect(plain(ev('site:published'))).toBe('When the site is published');
    expect(plain(ev('site:page-unpublished'))).toBe('When a page is unpublished');
    expect(plain(ev('site:page-not-found'))).toBe('When a visitor finds no page');
    expect(plain(ev('site:publish-failed'))).toBe('When publishing fails');
    expect(plain(ev('site:media-added'))).toBe('When a picture or file is added');
    expect(plain(ev('site:submission-status-changed'))).toBe('When an entry is approved or rejected');
  });
  it('names the button of site:action-pressed from the server label', () => {
    const parts = ev('site:action-pressed', 'A button is pressed: Call me');
    expect(plain(parts)).toBe('When the button Call me is pressed');
    expect(strong(parts)).toEqual(['Call me']);
    expect(plain(ev('site:action-pressed', 'A button is pressed'))).toBe('When a button is pressed');
  });
  it('shows the server label for an event it does not know', () => {
    expect(plain(ev('shop:order-paid', 'An order is paid'))).toBe('An order is paid');
  });
});

describe('the sentence of a schedule', () => {
  const s = (cron: string) => scheduleText(cron, t as never, day);
  it('reads the simple shapes', () => {
    expect(s('0 3 * * 1')).toBe('Every Monday at 03:00');
    expect(s('30 18 * * 0')).toBe('Every Sunday at 18:30');
    expect(s('0 7 * * 7')).toBe('Every Sunday at 07:00');
    expect(s('0 2 * * *')).toBe('Every day at 02:00');
    expect(s('0 * * * *')).toBe('Every hour');
    expect(s('15 * * * *')).toBe('Every hour at minute 15');
    expect(s('*/10 * * * *')).toBe('Every 10 minutes');
    expect(s('0 9 1 * *')).toBe('On day 1 of every month at 09:00');
  });
  it('gives null for anything else, and the row then shows the server label', () => {
    expect(s('0 9 * * 1-5')).toBeNull();
    expect(s('0 9 1 6 *')).toBeNull();
    expect(s('99 9 * * *')).toBeNull();
    expect(s('nonsense')).toBeNull();
    expect(s(undefined)).toBeNull();
    expect(plain(when(automation('x', { kind: 'schedule', when: { kind: 'schedule', label: 'Weekdays at nine', schedule: '0 9 * * 1-5' }, usedBy: [] })))).toBe('Weekdays at nine');
    expect(plain(when(automation('x', { kind: 'schedule', when: { kind: 'schedule', label: 'x', schedule: '0 3 * * 1' }, usedBy: [] })))).toBe('Every Monday at 03:00');
  });
});

describe('the "then" part', () => {
  it('never shows template syntax', () => {
    expect(withoutTemplates('create a task {{ trigger.data.name }} in DEMO')).toBe('create a task … in DEMO');
    expect(withoutTemplates('{{ a }}{{ b }} and {{ c }}')).toBe('… and …');
    expect(thenText({ then: { text: 'email {{ x }}' } })).toBe('email …');
    expect(thenText({ then: { text: 'plain text' } })).toBe('plain text');
  });
  it('joins both halves as plain text for a label', () => {
    expect(sentenceText(automation('x', { kind: 'event', when: { kind: 'event', label: 'x', event: 'site:published' }, then: { text: 'email a@b.co' }, usedBy: [] }), t as never, day)).toBe('When the site is published → email a@b.co');
  });
});
