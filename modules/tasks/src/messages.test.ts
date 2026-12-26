import { describe, expect, it } from 'vitest';
import { LOCALES } from '@qodalis/console-kit';
import { messages } from './messages';

const en = messages.tasks.en as Record<string, string>;
const table = (code: string) => (messages.tasks as unknown as Record<string, Record<string, string>>)[code];
const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

describe('tasks messages', () => {
  it('every message key exists in all 11 languages with the same placeholders', () => {
    expect(LOCALES).toHaveLength(11);
    for (const { code } of LOCALES) {
      const texts = table(code);
      // A count text has a form per plural category of the language (`key_one`, `key_few`, `key_other`, ...): `_other` is in every language
      const base = (key: string) => key.replace(/_(zero|one|two|few|many)$/, '');
      const isPlural = (key: string) => /_(zero|one|two|few|many|other)$/.test(key);
      expect(Object.keys(en).filter(key => !texts[key] && !/_(zero|one|two|few|many)$/.test(key)), `${code} lacks`).toEqual([]);
      expect(Object.keys(texts).filter(key => !(key in en) && !(isPlural(key) && base(key) + '_other' in en)), `${code} extra`).toEqual([]);
      for (const [key, text] of Object.entries(texts)) {
        const source = key in en ? en[key] : en[base(key) + '_other'];
        expect(names(text), `${code} ${key}`).toEqual(names(source));
      }
    }
  });

  it('translates for real: no language but English repeats the English text of a sentence', () => {
    for (const { code } of LOCALES) {
      if (code === 'en') continue;
      const same = Object.entries(en).filter(([key, text]) => text.length > 20 && table(code)[key] === text);
      expect(same.map(([key]) => key), code).toEqual([]);
    }
  });

  it('has the texts the code builds keys for', () => {
    const wanted = [
      ...['none', 'low', 'medium', 'high', 'urgent'].map(p => `priority.${p}`),
      ...['viewer', 'member', 'admin'].map(r => `role.${r}`),
      ...['todo', 'active', 'done'].map(c => `category.${c}`),
      ...['overdue', 'today', 'week', 'none'].map(d => `due.${d}`),
      ...['created', 'commented', 'comment_edited', 'comment_deleted', 'deleted'].map(k => `activity.${k}`),
      ...['title', 'description', 'status', 'priority', 'assignees', 'labels', 'due', 'start', 'parent', 'reporter', 'created', 'updated', 'project'].map(f => `field.${f}`),
      ...['general', 'members', 'statuses', 'labels'].map(s => `settings.${s}`),
      ...['mywork', 'board', 'list', 'projects'].map(t => `tab.${t}`),
      ...['assigned', 'mentioned', 'due', 'watching', 'approval'].map(k => `mywork.kind.${k}`),
    ];
    for (const key of wanted) expect(en[key], key).toBeTruthy();
  });

  it('never says dashboard', () => {
    for (const { code } of LOCALES) expect(Object.values(table(code)).filter(text => /dashboard/i.test(text)), code).toEqual([]);
  });
});
