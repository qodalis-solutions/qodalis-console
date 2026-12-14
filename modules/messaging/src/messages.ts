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

/** The Messaging page's texts in the Console's 11 languages (one file per language, English is the source). */
const messaging = defineMessages({ en, es, fr, de, pt, it, ja, ko, zh, ru, ro });

export const messages = { messaging };
