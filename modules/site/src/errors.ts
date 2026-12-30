import { useCallback } from 'react';
import { errorText } from '@qodalis/console-kit';
import { errorBody } from './api';
import { useI18n } from './i18n';

/** The codes of the server's refusals that have a text of their own (`site.errors.<code>`). */
export const ERROR_CODES = [
  'conflict', 'stale', 'in_use', 'has_children', 'published', 'render_on_client', 'address_taken', 'slug_taken', 'home_not_published', 'path_conflict',
  'too_many_pages', 'reserved_slug', 'home_page', 'invalid_parent', 'too_deep', 'path_too_long', 'active_version', 'unknown_media', 'unknown_page',
  'invalid_link', 'invalid_theme', 'too_large', 'unsupported_type', 'too_many_requests', 'invalid_build',
] as const;

/** The text of a failed call: a friendly, translated one for the codes above, else the server's own message. */
export function useErrorText(): (err: unknown) => string {
  const { t } = useI18n();
  return useCallback(err => {
    const code = errorBody(err)?.code;
    return code && (ERROR_CODES as readonly string[]).includes(code) ? t(`site.errors.${code}` as Parameters<typeof t>[0]) : errorText(err);
  }, [t]);
}

/** Whether the server named a field: the kit then shows the refusal under that field. */
export const hasField = (err: unknown) => !!errorBody(err)?.field;

/** The text for a field: the friendly one for the codes above, else the field message the server sent, else the kit's text. */
export function useFieldErrorText(): (err: unknown) => string {
  const friendly = useErrorText();
  return useCallback(err => {
    const body = errorBody(err);
    return body?.code && body.code !== 'invalid_theme' && (ERROR_CODES as readonly string[]).includes(body.code) ? friendly(err) : body?.error ?? friendly(err);
  }, [friendly]);
}
