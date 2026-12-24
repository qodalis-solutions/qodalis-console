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
import { peopleMessages } from './peopleMessages';
import { taskMessages } from './taskMessages';


/** The Flows page's texts in the Console's 11 languages (one file per language, English is the source). */
const flows = defineMessages({
  en: { ...en, ...actionMessages.en, ...paramMessages.en, ...taskMessages.en, ...peopleMessages.en },
  es: { ...es, ...actionMessages.es, ...paramMessages.es, ...taskMessages.es, ...peopleMessages.es },
  fr: { ...fr, ...actionMessages.fr, ...paramMessages.fr, ...taskMessages.fr, ...peopleMessages.fr },
  de: { ...de, ...actionMessages.de, ...paramMessages.de, ...taskMessages.de, ...peopleMessages.de },
  pt: { ...pt, ...actionMessages.pt, ...paramMessages.pt, ...taskMessages.pt, ...peopleMessages.pt },
  it: { ...it, ...actionMessages.it, ...paramMessages.it, ...taskMessages.it, ...peopleMessages.it },
  ja: { ...ja, ...actionMessages.ja, ...paramMessages.ja, ...taskMessages.ja, ...peopleMessages.ja },
  ko: { ...ko, ...actionMessages.ko, ...paramMessages.ko, ...taskMessages.ko, ...peopleMessages.ko },
  zh: { ...zh, ...actionMessages.zh, ...paramMessages.zh, ...taskMessages.zh, ...peopleMessages.zh },
  ru: { ...ru, ...actionMessages.ru, ...paramMessages.ru, ...taskMessages.ru, ...peopleMessages.ru },
  ro: { ...ro, ...actionMessages.ro, ...paramMessages.ro, ...taskMessages.ro, ...peopleMessages.ro },
});

export const messages = { flows };
