// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import MovedToSystem from './MovedToSystem';

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search + l.hash}</output>;
}
function go(from: string) {
  render(
    <MemoryRouter initialEntries={[from]}>
      <Routes>
        <Route path="/connections/*" element={<MovedToSystem tab="connections" from="/connections" />} />
        <Route path="/secrets/*" element={<MovedToSystem tab="secrets" from="/secrets" />} />
        <Route path="/x/tokens/*" element={<MovedToSystem tab="tokens" from="/x/tokens" />} />
        <Route path="/tokens/*" element={<MovedToSystem tab="tokens" from="/tokens" />} />
        <Route path="/system/*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
  return screen.getByTestId('where').textContent;
}
afterEach(cleanup);

describe('the old addresses of Connections, Secrets and API tokens', () => {
  it.each([
    ['/connections', '/system/connections'],
    ['/connections/', '/system/connections/'],
    ['/connections?q=main&page=2&size=10', '/system/connections?q=main&page=2&size=10'],
    ['/connections?q=a%20b#x', '/system/connections?q=a%20b#x'],
    ['/secrets', '/system/secrets'],
    ['/secrets?q=smtp.password&managed=true', '/system/secrets?q=smtp.password&managed=true'],
    ['/x/tokens', '/system/tokens'],
    ['/x/tokens/abc?all=true', '/system/tokens/abc?all=true'],
    ['/tokens/abc/def?x=1#h', '/system/tokens/abc/def?x=1#h'],
  ])('%s goes to %s', (from, to) => {
    expect(go(from)).toBe(to);
  });
});
