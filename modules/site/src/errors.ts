import { useCallback } from 'react';
import { errorText } from '@qodalis/console-kit';
import { errorBody } from './api';
import { useI18n } from './i18n';

/** The codes of the server's refusals that have a text of their own (`site.errors.<code>`). */
export const ERROR_CODES = [
  'conflict', 'stale', 'in_use', 'has_children', 'published', 'render_on_client', 'address_taken', 'slug_taken', 'home_not_published', 'path_conflict',
  'too_many_pages', 'reserved_slug', 'home_page', 'invalid_parent', 'too_deep', 'path_too_long', 'active_version', 'unknown_media', 'unknown_page',
  'invalid_link', 'invalid_theme', 'too_large', 'unsupported_type', 'too_many_requests', 'invalid_build',
  'item_page_exists', 'unknown_collection', 'not_an_item_collection', 'collection_not_allowed', 'source_unavailable', 'no_data_explorer', 'unknown_source',
  'query_failed', 'unknown_field', 'multiple_paged_lists', 'item_block_outside_item_page',
  'name_taken', 'too_many_parts', 'unknown_part', 'wrong_part_kind', 'invalid_kind', 'revision_required', 'invalid_warnings', 'forbidden',
  'files_unavailable', 'no_writable_root', 'not_a_file',
  'theme_exists', 'theme_newer', 'theme_builtin', 'theme_in_use', 'invalid_package', 'reserved_address', 'unknown_theme', 'unknown_scheme', 'theme_missing', 'preview_too_large',
  'store_unavailable', 'theme_incompatible', 'integrity_mismatch', 'download_refused', 'store_invalid', 'theme_not_found', 'not_a_theme', 'not_a_store_theme', 'theme_changed',
  'decorative_with_alt', 'unknown_theme_page', 'unknown_theme_section', 'export_invalid',
] as const;

/** The codes whose field message from the server says more than the friendly text (it names the theme value or the database's own refusal). */
const SERVER_TEXT_CODES = ['invalid_theme', 'query_failed'];

const listed = (code: string | undefined): code is string => !!code && (ERROR_CODES as readonly string[]).includes(code);

/**
 * The code to explain: the refusal's own, or for `invalid_document` (the server's check of a page document, with
 * `errors: [{ path, code, message }]`) the code of the first of those errors when it has a text of its own.
 */
export function friendlyCode(err: unknown): string | undefined {
  const body = errorBody(err);
  if (body?.code === 'invalid_document') {
    const first = body.errors?.[0]?.code;
    return listed(first) ? first : undefined;
  }
  return listed(body?.code) ? body?.code : undefined;
}

/** The text of a failed call: a friendly, translated one for the codes above, else the server's own message. */
export function useErrorText(): (err: unknown) => string {
  const { t } = useI18n();
  return useCallback(err => {
    // A 403 is always the permission rule (a menu of the header or footer, a header or footer part): one clear text
    const code = errorBody(err)?.status === 403 ? 'forbidden' : friendlyCode(err);
    return code ? t(`site.errors.${code}` as Parameters<typeof t>[0]) : errorText(err);
  }, [t]);
}

/** Whether the server named a field: the kit then shows the refusal under that field. */
export const hasField = (err: unknown) => !!errorBody(err)?.field;

/** The text for a field: the friendly one for the codes above, else the field message the server sent, else the kit's text. */
export function useFieldErrorText(): (err: unknown) => string {
  const friendly = useErrorText();
  return useCallback(err => {
    const code = friendlyCode(err);
    return code && !SERVER_TEXT_CODES.includes(code) ? friendly(err) : errorBody(err)?.error ?? friendly(err);
  }, [friendly]);
}
