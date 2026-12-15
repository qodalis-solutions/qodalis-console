import { pattern, required, type Rule } from '@qodalis/console-kit';

/** The servers' rule for user and group names: 1-64 characters of [A-Za-z0-9._@-], starting with a letter or digit. */
export const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,63}$/;

/** Required, then the servers' name pattern (checked on the trimmed text, as the dialogs send it), with its message. */
export const nameRules = <F = Record<string, unknown>>(message: string): Rule<string, F>[] => [required<string, F>(), pattern<F>(NAME_PATTERN, message)];
