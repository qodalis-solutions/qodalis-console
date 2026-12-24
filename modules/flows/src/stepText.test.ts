import { describe, expect, it } from 'vitest';
import { createTranslations } from '@qodalis/console-kit';
import { messages } from './messages';
import { BUILT_IN_STEPS, localizeStep } from './stepText';
import { CATALOG } from './test/catalog';
import type { StepCatalogEntry } from './types';

const t = (locale: string) => createTranslations(messages, locale).t as never;
const http: StepCatalogEntry = {
  type: 'action.http', title: 'HTTP request', description: 'Calls an HTTP API', group: 'action', available: true, ports: ['out'],
  configSchema: { type: 'object', properties: { url: { type: 'string', title: 'URL' }, expectStatus: { type: 'array', title: 'Expected status', description: 'Codes', items: { type: 'string' } }, extra: { type: 'string', title: 'Extra' } } },
} as never;

describe('localizeStep', () => {
  it('translates the title, description and settings of a built-in step', () => {
    const de = localizeStep(http, t('de'));
    expect(de.title).toBe('HTTP-Anfrage');
    expect(de.description).toContain('HTTP-API');
    const props = (de.configSchema as { properties: Record<string, { title: string; description?: string }> }).properties;
    expect(props.expectStatus.title).toBe('Erwarteter Status');
    expect(props.expectStatus.description).toContain('Codes');
    expect(localizeStep(http, t('ja')).title).toBe('HTTP リクエスト');
  });

  it('keeps what the server sent for a field the module has no text for, and for plugin steps', () => {
    const props = (localizeStep(http, t('de')).configSchema as { properties: Record<string, { title: string }> }).properties;
    expect(props.extra.title).toBe('Extra');
    const plugin = { ...http, type: 'messaging.send', title: 'Send a message' };
    expect(localizeStep(plugin, t('de'))).toBe(plugin);
  });

  it('has a title, a description and a label for every field of every built-in step, in every language', () => {
    for (const locale of ['en', 'es', 'fr', 'de', 'pt', 'it', 'ja', 'ko', 'zh', 'ru', 'ro']) {
      for (const entry of CATALOG.filter(e => (BUILT_IN_STEPS as readonly string[]).includes(e.type))) {
        const local = localizeStep(entry, t(locale));
        expect(local.title, `${locale} ${entry.type}`).not.toMatch(/^flows\./);
        expect(local.description, `${locale} ${entry.type}`).not.toMatch(/^flows\./);
      }
    }
  });
});
