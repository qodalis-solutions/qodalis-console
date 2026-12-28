import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../api/client';
import { vaultError } from './vaultError';

const failure = (status: number, body: unknown) => new ApiError(JSON.stringify(body), status, '', JSON.stringify(body));

describe('vaultError', () => {
  it('reads the code, the message, the retry time and the field errors of the server', () => {
    expect(vaultError(failure(429, { error: 'slow down', code: 'rate_limited', retryAfterSeconds: 42 }))).toEqual({ status: 429, code: 'rate_limited', message: 'slow down', retryAfterSeconds: 42 });
    expect(vaultError(failure(400, { error: 'bad', code: 'invalid', fields: { value: 'too long' } }))).toMatchObject({ code: 'invalid', fields: { value: 'too long' } });
    expect(vaultError(failure(409, { error: 'stale', code: 'version_conflict' })).code).toBe('version_conflict');
  });

  it('copes with a body that is not JSON and with errors that are not API errors', () => {
    expect(vaultError(new ApiError('Bad gateway', 502, 'Bad Gateway', 'Bad gateway'))).toEqual({ status: 502, message: 'Bad gateway' });
    expect(vaultError(new Error('Failed to fetch'))).toEqual({ message: 'Failed to fetch' });
  });
});
