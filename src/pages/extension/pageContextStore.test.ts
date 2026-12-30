import { beforeEach, describe, expect, it } from 'vitest';
import { clearPageContext, consoleHref, consoleRoute, getPageContext, setPageContext } from './pageContextStore';

const a = Symbol('a');
const b = Symbol('b');
const run = { plugin: 'flows', kind: 'run', id: '9', title: 'Run 9' };

beforeEach(() => clearPageContext(a));

describe('the page context store', () => {
  it('holds the value of the last owner and clears it for that owner only', () => {
    setPageContext(a, run);
    expect(getPageContext()).toEqual(run);
    // A page that unmounts late must not clear the next page's value
    setPageContext(b, { ...run, id: '10' });
    clearPageContext(a);
    expect(getPageContext()?.id).toBe('10');
    clearPageContext(b);
    expect(getPageContext()).toBeUndefined();
  });

  it('gives the Console route below its base address, with the query', () => {
    expect(consoleRoute({ pathname: '/qd/admin/x/flows/runs/9', search: '?tab=log' }, '/qd/admin/')).toBe('/x/flows/runs/9?tab=log');
    expect(consoleRoute({ pathname: '/qd/admin', search: '' }, '/qd/admin/')).toBe('/');
    expect(consoleRoute({ pathname: '/qd/administrator', search: '' }, '/qd/admin/')).toBe('/qd/administrator');
    expect(consoleRoute({ pathname: '/plugins/weather', search: '' }, '/')).toBe('/plugins/weather');
  });

  it('puts a route under the base the Console is served at', () => {
    expect(consoleHref('/x/flows/runs/9', '/qd/admin/')).toBe('/qd/admin/x/flows/runs/9');
    expect(consoleHref('/x/flows/runs/9', '/xadmin/')).toBe('/xadmin/x/flows/runs/9');
    expect(consoleHref('/x/flows/runs/9', '/')).toBe('/x/flows/runs/9');
  });
});
