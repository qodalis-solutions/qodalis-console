import type { ReactNode } from 'react';
import type { SecretStatus, SecretType } from '@qodalis/console-kit';

const ICON = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false } as const;

/** Plain, generic glyphs for the six secret types. */
export function SecretTypeIcon({ type, size = 20 }: { type: SecretType; size?: number }): ReactNode {
  const props = { ...ICON, width: size, height: size };
  switch (type) {
    case 'login': // a person
      return <svg {...props}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" /></svg>;
    case 'keyvalue': // rows
      return <svg {...props}><path d="M4 7h6M14 7h6M4 12h6M14 12h6M4 17h6M14 17h6" /></svg>;
    case 'json': // braces
      return <svg {...props}><path d="M9 4C6 4 7 8 5 10c2 2 1 6 4 6M15 4c3 0 2 4 4 6-2 2-1 6-4 6" /></svg>;
    case 'certificate': // a ribbon
      return <svg {...props}><circle cx="12" cy="9" r="5" /><path d="m9 13-2 7 5-3 5 3-2-7" /></svg>;
    case 'file': // a page
      return <svg {...props}><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /></svg>;
    default: // a key
      return <svg {...props}><circle cx="8" cy="12" r="4" /><path d="M12 12h9M18 12v4M15 12v3" /></svg>;
  }
}

/** The message keys of each type's title and one-line description. */
export const TYPE_KEYS: Record<SecretType, { title: `vault.type_${SecretType}`; hint: `vault.typeHint_${SecretType}` }> = {
  text: { title: 'vault.type_text', hint: 'vault.typeHint_text' },
  login: { title: 'vault.type_login', hint: 'vault.typeHint_login' },
  keyvalue: { title: 'vault.type_keyvalue', hint: 'vault.typeHint_keyvalue' },
  json: { title: 'vault.type_json', hint: 'vault.typeHint_json' },
  certificate: { title: 'vault.type_certificate', hint: 'vault.typeHint_certificate' },
  file: { title: 'vault.type_file', hint: 'vault.typeHint_file' },
};

/** The fields of each type, in the order shown. `text` has the one value (no field name). */
export const TYPE_FIELDS: Record<SecretType, readonly string[]> = {
  text: [],
  login: ['username', 'password', 'url', 'notes'],
  keyvalue: [],
  json: [],
  certificate: ['certificate', 'privateKey', 'chain', 'passphrase'],
  file: ['content', 'fileName', 'contentType'],
};

export const STATUS_VARIANT: Record<SecretStatus, 'success' | 'warning' | 'error'> = { ok: 'success', due_soon: 'warning', overdue: 'warning', expired: 'error' };
