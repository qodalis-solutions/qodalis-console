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
import { hookMessages } from './hookMessages';
import { traceMessages } from './traceMessages';
import { outMessages } from './outMessages';
import { peopleMessages } from './peopleMessages';
import { stepMessages } from './stepMessages';
import { taskMessages } from './taskMessages';
import { taskStepMessages } from './taskStepMessages';
import { statsMessages } from './statsMessages';


/** The Flows page's texts in the Console's 11 languages (one file per language, English is the source). */
const flows = defineMessages({
  en: { ...en, ...actionMessages.en, ...paramMessages.en, ...taskMessages.en, ...peopleMessages.en, ...stepMessages.en, ...hookMessages.en, ...outMessages.en, ...traceMessages.en, ...statsMessages.en, ...taskStepMessages.en },
  es: { ...es, ...actionMessages.es, ...paramMessages.es, ...taskMessages.es, ...peopleMessages.es, ...stepMessages.es, ...hookMessages.es, ...outMessages.es, ...traceMessages.es, ...statsMessages.es, ...taskStepMessages.es },
  fr: { ...fr, ...actionMessages.fr, ...paramMessages.fr, ...taskMessages.fr, ...peopleMessages.fr, ...stepMessages.fr, ...hookMessages.fr, ...outMessages.fr, ...traceMessages.fr, ...statsMessages.fr, ...taskStepMessages.fr },
  de: { ...de, ...actionMessages.de, ...paramMessages.de, ...taskMessages.de, ...peopleMessages.de, ...stepMessages.de, ...hookMessages.de, ...outMessages.de, ...traceMessages.de, ...statsMessages.de, ...taskStepMessages.de },
  pt: { ...pt, ...actionMessages.pt, ...paramMessages.pt, ...taskMessages.pt, ...peopleMessages.pt, ...stepMessages.pt, ...hookMessages.pt, ...outMessages.pt, ...traceMessages.pt, ...statsMessages.pt, ...taskStepMessages.pt },
  it: { ...it, ...actionMessages.it, ...paramMessages.it, ...taskMessages.it, ...peopleMessages.it, ...stepMessages.it, ...hookMessages.it, ...outMessages.it, ...traceMessages.it, ...statsMessages.it, ...taskStepMessages.it },
  ja: { ...ja, ...actionMessages.ja, ...paramMessages.ja, ...taskMessages.ja, ...peopleMessages.ja, ...stepMessages.ja, ...hookMessages.ja, ...outMessages.ja, ...traceMessages.ja, ...statsMessages.ja, ...taskStepMessages.ja },
  ko: { ...ko, ...actionMessages.ko, ...paramMessages.ko, ...taskMessages.ko, ...peopleMessages.ko, ...stepMessages.ko, ...hookMessages.ko, ...outMessages.ko, ...traceMessages.ko, ...statsMessages.ko, ...taskStepMessages.ko },
  zh: { ...zh, ...actionMessages.zh, ...paramMessages.zh, ...taskMessages.zh, ...peopleMessages.zh, ...stepMessages.zh, ...hookMessages.zh, ...outMessages.zh, ...traceMessages.zh, ...statsMessages.zh, ...taskStepMessages.zh },
  ru: { ...ru, ...actionMessages.ru, ...paramMessages.ru, ...taskMessages.ru, ...peopleMessages.ru, ...stepMessages.ru, ...hookMessages.ru, ...outMessages.ru, ...traceMessages.ru, ...statsMessages.ru, ...taskStepMessages.ru },
  ro: { ...ro, ...actionMessages.ro, ...paramMessages.ro, ...taskMessages.ro, ...peopleMessages.ro, ...stepMessages.ro, ...hookMessages.ro, ...outMessages.ro, ...traceMessages.ro, ...statsMessages.ro, ...taskStepMessages.ro },
});

export const messages = { flows };
