import { describe, expect, it } from 'vitest';
import { consolePath } from './subscriberText';

describe('consolePath', () => {
  it('keeps a path of the Console and sends flows and jobs to the modules', () => {
    expect(consolePath('/events?tab=map')).toBe('/events?tab=map');
    expect(consolePath('/flows/abc')).toBe('/x/flows/abc');
    expect(consolePath('/jobs/a%20b')).toBe('/x/jobs/a%20b');
    expect(consolePath('/flows')).toBe('/x/flows');
    expect(consolePath('/')).toBe('/');
  });

  it.each([
    'javascript:alert(1)', 'JavaScript:alert(1)', 'jAvAsCrIpT:alert(1)', 'data:text/html,<script>alert(1)</script>',
    'DATA:text/html;base64,AAAA', 'https://evil.example/phish', 'HTTP://evil.example', '//evil.example', '/\\evil.example', '\\\\evil.example',
    '  /flows/a', '\t/flows/a', '\n/flows/a', ' javascript:alert(1)', '/flows/a b', '/flows/a\nb', '/flows/a\u0000b', '/flows/a\u0085b',
    '/\tevil.example', '/\n/evil.example', '/%2F/evil.example'.replace('/%2F', '%2F%2F'), '%2Fevil.example', 'flows/a', '', 'mailto:a@b.c',
    '/%2F%2Fevil.example', '/%5Cevil.example', '/%0d%0aevil', '/flows/%00', '/%E0%A4%A',
  ])('rejects %j', link => {
    expect(consolePath(link)).toBeNull();
  });

  it('rejects what is not a string', () => {
    expect(consolePath(undefined)).toBeNull();
    expect(consolePath(null)).toBeNull();
    expect(consolePath(42)).toBeNull();
    expect(consolePath({ toString: () => '/x' })).toBeNull();
  });
});
