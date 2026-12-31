import { describe, expect, it } from 'vitest';
import type { RecipeField } from './actionsApi';
import { buttonLabelFor, countPlaceholderActions, fieldProblem, recipeIcon, refusedKey } from './actionsView';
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
    expect(savedNotice({ name: 'a', rebuilt: false, live: false, reason: 'scheduled' }, t)).toBe('site.texts.savedScheduled:a');
    expect(savedNotice({ name: 'a', rebuilt: false, live: false, reason: 'rate_limited' }, t)).toBe('site.texts.savedRateLimited:a');
    expect(savedNotice({ name: 'a', rebuilt: false }, t)).toBe('site.texts.saved:a');
  });
});

describe('the label a button gives its action', () => {
  const hero = { primaryLabel: 'Create your inbox', primaryLink: { type: 'action' }, secondaryLabel: 'Learn more', items: [{ label: 'One', link: {} }, { title: 'x', link: {} }], rowActionLabel: 'Remove', label: 'Fallback' };
  it('pairs a link field with its label field', () => {
    expect(buttonLabelFor(hero, 'primaryLink')).toBe('Create your inbox');
    expect(buttonLabelFor(hero, 'secondaryLink')).toBe('Learn more');
    expect(buttonLabelFor(hero, 'items[0].link')).toBe('One');
    expect(buttonLabelFor(hero, 'rowAction')).toBe('Remove');
  });
  it('falls back to a label beside it, and to nothing (the server names it then)', () => {
    expect(buttonLabelFor(hero, 'items[1].link')).toBeNull();
    expect(buttonLabelFor({ label: ' Go ', link: {} }, 'link')).toBe('Go');
    expect(buttonLabelFor({ primaryLabel: '  ', primaryLink: {} }, 'primaryLink')).toBeNull();
    expect(buttonLabelFor({}, 'items[3].link')).toBeNull();
    expect(buttonLabelFor({ primaryLabel: 'x'.repeat(200) }, 'primaryLink')?.length).toBe(80);
  });
});

describe('placeholder action links and recipe icons', () => {
  it('counts the links that name no action yet', () => {
    expect(countPlaceholderActions([{ settings: { a: { type: 'action', placeholder: 'x' }, items: [{ link: { type: 'action', placeholder: 'y' } }, { link: { type: 'action', actionId: 'a1' } }] } }])).toBe(2);
    expect(countPlaceholderActions({ type: 'url', url: 'https://x.test' })).toBe(0);
  });
  it('gives each recipe its own icon', () => {
    const icons = ['email-me', 'notify-me', 'create-task', 'call-url', 'run-flow', 'add-row'].map(recipeIcon);
    expect(new Set(icons).size).toBe(6);
    expect(recipeIcon('unknown')).toBe('flows');
  });
});
