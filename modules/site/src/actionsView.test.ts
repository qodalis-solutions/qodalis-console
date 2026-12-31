import { describe, expect, it } from 'vitest';
import type { RecipeField } from './actionsApi';
import { fieldProblem, refusedKey } from './actionsView';
import { savedNotice } from './TextsTab';

const field = (name: string, type: RecipeField['type'], required = true): RecipeField => ({ name, label: name, type, required });

describe('recipe fields the server checks', () => {
  it('takes one to five literal addresses', () => {
    const to = field('to', 'email');
    expect(fieldProblem(to, 'a@b.co')).toBeNull();
    expect(fieldProblem(to, 'a@b.co, c@d.co;e@f.co g@h.co')).toBeNull();
    expect(fieldProblem(to, 'a@b.co,b@b.co,c@b.co,d@b.co,e@b.co,f@b.co')).toBe('emails');
    expect(fieldProblem(to, 'a@b.co, nope')).toBe('email');
    expect(fieldProblem(to, '')).toBe('required');
    expect(fieldProblem(to, '{{ trigger.data.email }}')).toBe('placeholder');
  });
  it('takes only https addresses', () => {
    const url = field('url', 'url');
    expect(fieldProblem(url, 'https://example.com/hook')).toBeNull();
    expect(fieldProblem(url, 'http://example.com/hook')).toBe('https');
    expect(fieldProblem(url, 'example.com')).toBe('https');
  });
  it('lets only a subject, a message and a title hold placeholders', () => {
    for (const name of ['subject', 'message', 'title']) expect(fieldProblem(field(name, 'text', false), 'Hello {{ trigger.data.name }}')).toBeNull();
    expect(fieldProblem(field('project', 'project'), '{{ x }}')).toBe('placeholder');
    expect(fieldProblem(field('flow', 'flow'), '{{ x }}')).toBe('placeholder');
  });
});

describe('why a press was refused', () => {
  it('names the known reasons and falls back for another', () => {
    expect(refusedKey('too_fast')).toBe('site.actions.refused.too_fast');
    expect(refusedKey('limit_site')).toBe('site.actions.refused.limit_site');
    expect(refusedKey('spam')).toBe('site.actions.refused.spam');
    expect(refusedKey('something')).toBe('site.actions.refused.other');
    expect(refusedKey(undefined)).toBe('site.actions.refused.other');
  });
});

describe('what a saved text says', () => {
  const t = ((key: string, p?: Record<string, string>) => `${key}:${p?.name}`) as never;
  it('is live, live after the next publish, or just saved', () => {
    expect(savedNotice({ name: 'a', rebuilt: false, live: true }, t)).toBe('site.texts.savedLive:a');
    expect(savedNotice({ name: 'a', rebuilt: true }, t)).toBe('site.texts.savedLive:a');
    expect(savedNotice({ name: 'a', rebuilt: false, live: false, reason: 'publish_needed' }, t)).toBe('site.texts.savedPublishNeeded:a');
    expect(savedNotice({ name: 'a', rebuilt: false }, t)).toBe('site.texts.saved:a');
  });
});
