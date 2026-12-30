import { useTranslations } from '@qodalis/console-kit';
import { messages } from './messages';

/** The page's texts and formatters in the Console's language. */
export const useI18n = () => {
  const translations = useTranslations(messages);
  const { t } = translations;
  /** A text by key, else `fallback` (the catalogue's English text for blocks, fields and options). */
  const tOr = (key: string, fallback: string) => {
    const text = (t as (key: string) => string)(key);
    return text === key ? fallback : text;
  };
  return {
    ...translations,
    tOr,
    /** `site.block.<type>`, else the catalogue title. */
    blockTitle: (type: string, fallback: string) => tOr(`site.block.${type}`, fallback),
    /** `site.field.<type>.<name>` (a list row's field: `<type>.<list>.<name>`), else the catalogue label. */
    fieldLabel: (path: string, fallback: string) => tOr(`site.field.${path}`, fallback),
    /** `site.option.<type>.<field>.<value>`, else the catalogue label. */
    optionLabel: (path: string, fallback: string) => tOr(`site.option.${path}`, fallback),
  };
};
export type Translate = ReturnType<typeof useI18n>['t'];
export type MessageKey = Parameters<Translate>[0];
