export const MIN_PASSPHRASE = 12;
export type Strength = 'weak' | 'fair' | 'strong';

/** A rough hint, not a promise: repeated characters are weak, long or mixed phrases are strong. */
export function passphraseStrength(text: string): Strength {
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9\s]/].filter(re => re.test(text)).length + (/\s/.test(text) ? 1 : 0);
  if (new Set(text).size <= 4) return 'weak';
  if (text.length >= 20 || (text.length >= 14 && classes >= 3)) return 'strong';
  return text.length >= MIN_PASSPHRASE && classes >= 2 ? 'fair' : 'weak';
}
