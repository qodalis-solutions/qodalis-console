import { useEffect, useState } from 'react';
import { useApi } from '@qodalis/console-kit';
import { checkAddress, type AddressCheck } from './api';
import { addressBody, localProblems, type AddressValue, type LocalProblems } from './addressView';

/** How long the values rest before the server is asked. */
export const CHECK_DELAY_MS = 400;

export interface AddressCheckState {
  local: LocalProblems;
  /** The server's answer for the current values (null while they change, or when the check failed). */
  check: AddressCheck | null;
  /** The values were not yet checked by the server. */
  pending: boolean;
  /** The check could not be made (the save is left to the server). */
  failed: boolean;
}

/**
 * Checks an address with the server (`POST /sites/address-check`) once the values rest for a moment, and only when the Console finds nothing wrong itself.
 * `siteId` leaves the site being edited out of the clash test. `enabled` false: nothing is asked.
 */
export function useAddressCheck(value: AddressValue, siteId: string | undefined, enabled = true): AddressCheckState {
  const api = useApi();
  const body = addressBody(value);
  const local = localProblems(value);
  const key = JSON.stringify([siteId ?? null, body]);
  const [answer, setAnswer] = useState<{ key: string; check: AddressCheck | null; failed: boolean }>({ key: '', check: null, failed: false });
  useEffect(() => {
    if (!enabled || local.any) return;
    const timer = setTimeout(() => {
      checkAddress(api, { ...(siteId ? { siteId } : {}), ...body }).then(
        check => setAnswer({ key, check, failed: false }),
        () => setAnswer({ key, check: null, failed: true }),
      );
    }, CHECK_DELAY_MS);
    return () => clearTimeout(timer);
    // `body` and `local` follow `key`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key, enabled, local.any]);
  const current = answer.key === key;
  return { local, check: current ? answer.check : null, pending: enabled && !local.any && !current, failed: current && answer.failed };
}

/** The first thing that stops a save, as a code (`''`: nothing; `pending`: the server has not answered yet; `taken`; `server:<code>`; `local`). */
export function addressProblem(state: AddressCheckState): string {
  if (state.local.any) return 'local';
  if (state.pending) return 'pending';
  const error = state.check?.errors[0];
  if (error) return error.code === 'address_taken' ? 'taken' : `server:${error.code}`;
  return '';
}
