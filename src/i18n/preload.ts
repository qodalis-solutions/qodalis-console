import { currentLocale } from './currentLocale';
import { languages } from './languages';

/**
 * The reader's language, loading: imported first by `main.tsx` so the request leaves before the rest of the app is
 * evaluated (English has no chunk; a failed load leaves the Console in English, the provider picks a loaded language).
 */
export const languageReady: Promise<void> = languages.load(currentLocale()).catch(() => undefined);
