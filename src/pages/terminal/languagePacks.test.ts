import { describe, expect, it } from 'vitest';
import { LOCALES } from '../../i18n';
import { languagePackLoaders, loadLanguagePack } from './languagePacks';

describe('terminal language packs', () => {
  it('has a CLI language pack for every dashboard language', () => {
    const packs = Object.keys(languagePackLoaders).sort();
    const languages = LOCALES.map(l => l.code).filter(code => code !== 'en').sort();
    expect(packs).toEqual(languages);
  });

  it('loads only the pack of the language asked for, and none for English', async () => {
    expect(await loadLanguagePack('en')).toBeUndefined();
    expect(await loadLanguagePack('xx')).toBeUndefined();
    const pack = await loadLanguagePack('es');
    expect(pack?.module.name).toBe('@qodalis/cli-lang-es');
    expect(pack?.translations['cli.common.usage']).toBe('Uso:');
  });

  it('names every pack after its language', async () => {
    for (const code of Object.keys(languagePackLoaders)) {
      expect((await loadLanguagePack(code))?.module.name).toBe(`@qodalis/cli-lang-${code}`);
    }
  });
});
