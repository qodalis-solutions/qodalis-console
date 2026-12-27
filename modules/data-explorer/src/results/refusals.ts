import { DATA_EXPLORER_ERROR_CODES, type DataExplorerErrorCode, type DataExplorerRefusalCode } from '../api';

export const isLegacyCode = (code: string): code is DataExplorerErrorCode => (DATA_EXPLORER_ERROR_CODES as readonly string[]).includes(code);
export const NEW_CODES = ['single_statement', 'not_supported', 'unknown_object', 'duplicate_request', 'query_too_long'] as const;
export const isNewCode = (code: string): code is (typeof NEW_CODES)[number] => (NEW_CODES as readonly string[]).includes(code);

/** Whether the refusal has a text of its own here; any other code is shown as a failure with the server's message. */
export const isKnownRefusal = (code: DataExplorerRefusalCode): boolean => code === 'timeout' || isLegacyCode(code) || isNewCode(code);
