import { describe, expect, it } from 'vitest';
import { testHint } from './testHints';

describe('testHint: a hint for the common causes of a failed test', () => {
  it.each([
    ['connect ECONNREFUSED 127.0.0.1:5432', 'refused'],
    ['Connection refused', 'refused'],
    ['getaddrinfo ENOTFOUND db.nowhere', 'notFound'],
    ['No such host is known', 'notFound'],
    ['Could not resolve host: x', 'notFound'],
    ['connect ETIMEDOUT 10.0.0.1:5432', 'timeout'],
    ['Connection timed out after 15000 ms', 'timeout'],
    ['password authentication failed for user "app"', 'auth'],
    ['Login failed for user \'sa\'.', 'auth'],
    ['Access denied for user', 'auth'],
    ['WRONGPASS invalid username-password pair', 'auth'],
    ['something else entirely', null],
    ['', null],
    [undefined, null],
  ])('%s -> %s', (message, hint) => {
    expect(testHint(message)).toBe(hint);
  });
});
