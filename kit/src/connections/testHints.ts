export type TestHint = 'refused' | 'notFound' | 'timeout' | 'auth';

/** The common cause behind a failed test's message, when the message matches one: the dialog adds a hint for it. */
export function testHint(message: string | undefined): TestHint | null {
  if (!message) return null;
  if (/ECONNREFUSED|connection refused|actively refused/i.test(message)) return 'refused';
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|no such host|host is known|could not resolve|name or service not known|unknown host|nodename nor servname/i.test(message)) return 'notFound';
  if (/ETIMEDOUT|timed? ?out|timeout/i.test(message)) return 'timeout';
  if (/authentication|password|access denied|login failed|unauthori[sz]ed|not authori[sz]ed|WRONGPASS|invalid credentials|permission denied for user/i.test(message)) return 'auth';
  return null;
}
