import { useTranslations } from '@qodalis/console-kit';
import { messages } from './messages';
import type en from './messages.en';

export type MessageKey = keyof typeof en;
type Params = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: Params) => string;

/** The assistant's texts and formatters in the Console's language; the keys are the ones of `messages.en.ts` (without the `ai.` namespace). */
export function useI18n() {
  const i18n = useTranslations(messages);
  const t: Translate = (key, params) => i18n.t(`ai.${key}` as never, params as never);
  return { ...i18n, t };
}
