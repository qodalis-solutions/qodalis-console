import { defineMessages } from '@qodalis/console-kit';
import en from './messages.en';
import es from './messages.es';
import fr from './messages.fr';
import de from './messages.de';
import pt from './messages.pt';
import it from './messages.it';
import ja from './messages.ja';
import ko from './messages.ko';
import zh from './messages.zh';
import ru from './messages.ru';
import ro from './messages.ro';
import { actionMessages as a } from './actionMessages';

/** The Flows page's texts in the Console's 11 languages (one file per language, English is the source). */
const flows = defineMessages({
  en: { ...en, ...a.en }, es: { ...es, ...a.es }, fr: { ...fr, ...a.fr }, de: { ...de, ...a.de }, pt: { ...pt, ...a.pt }, it: { ...it, ...a.it },
  ja: { ...ja, ...a.ja }, ko: { ...ko, ...a.ko }, zh: { ...zh, ...a.zh }, ru: { ...ru, ...a.ru }, ro: { ...ro, ...a.ro },
});

export const messages = { flows };
