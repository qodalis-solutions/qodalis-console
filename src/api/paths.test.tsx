// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import { usePathSegment } from '../hooks/usePathSegment';
import { subscriberPath, typePath } from './events';

const Show = () => {
  const params = useParams();
  const segment = usePathSegment(params.key === undefined ? '/events/types/' : '/events/subscribers/', '');
  return <p data-testid="p">{segment}</p>;
};
const at = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/events/subscribers/:key" element={<Show />} /><Route path="/events/types/:type" element={<Show />} /></Routes>
  </MemoryRouter>,
);
afterEach(cleanup);

describe('paths of the type and subscriber pages', () => {
  it.each(['a:b', 'x%2Fy', 'x/y', '100%', 'a b', 'a%20b', '*', 'a~b', 'é', 'x%252Fy', '%2F', 'a%2fb', '%2F%2F', 'a%5Cb', '%252F', '..'])('the key read from the path is %j', key => {
    at(subscriberPath(key));
    expect(screen.getByTestId('p').textContent).toBe(key);
    cleanup();
    at(typePath(key));
    expect(screen.getByTestId('p').textContent).toBe(key);
  });
});
