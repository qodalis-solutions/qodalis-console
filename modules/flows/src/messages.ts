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
import { actionMessages } from './actionMessages';
import { paramMessages } from './paramMessages';


/** The Flows page's texts in the Console's 11 languages (one file per language, English is the source). */
const flows = defineMessages({
  en: { ...en, ...actionMessages.en, ...paramMessages.en },
  es: { ...es, ...actionMessages.es, ...paramMessages.es },
  fr: { ...fr, ...actionMessages.fr, ...paramMessages.fr },
  de: { ...de, ...actionMessages.de, ...paramMessages.de },
  pt: { ...pt, ...actionMessages.pt, ...paramMessages.pt },
  it: { ...it, ...actionMessages.it, ...paramMessages.it },
  ja: { ...ja, ...actionMessages.ja, ...paramMessages.ja },
  ko: { ...ko, ...actionMessages.ko, ...paramMessages.ko },
  zh: { ...zh, ...actionMessages.zh, ...paramMessages.zh },
  ru: { ...ru, ...actionMessages.ru, ...paramMessages.ru },
  ro: { ...ro, ...actionMessages.ro, ...paramMessages.ro },
});

export const messages = { flows };
