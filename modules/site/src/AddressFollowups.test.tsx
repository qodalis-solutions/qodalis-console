// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderSite, unmountSite, ALL } from './test/mount';
import { site } from './test/server';

afterEach(unmountSite);

const address = (options = {}, permissions = ALL) => renderSite('/s1?tab=settings&section=address', options, permissions);
const region = () => screen.findByRole('region', { name: 'Address' });
const save = () => within(screen.getByRole('region', { name: 'Address' })).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
const puts = (ctx: Awaited<ReturnType<typeof address>>) => ctx.site.calls.filter(c => c.method === 'PUT' && /\/sites\/s1$/.test(c.path));
const openAdvanced = async () => {
  const button = await screen.findByRole('button', { name: 'Advanced' });
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button);
};

describe('the address as it is', () => {
  it('shows an own domain without a guessed scheme, with a note, until a public address on that domain says it', async () => {
    await address({ sites: [site('s1', { hosts: ['localhost'] })] });
    const result = await screen.findByRole('status');
    await waitFor(() => expect(within(result).getByText('localhost/')).toBeTruthy());
    expect(result.textContent).not.toContain('https://localhost');
    expect(within(result).getByTestId('address-scheme-note').textContent).toBe('The scheme (http or https) and the port depend on how the server is reached.');
    unmountSite();
    await address({ sites: [site('s1', { hosts: ['localhost'], baseUrl: 'http://localhost:8080' })] });
    const again = await screen.findByRole('status');
    await waitFor(() => expect(within(again).getByText('http://localhost:8080/')).toBeTruthy());
    expect(within(again).queryByTestId('address-scheme-note')).toBeNull();
  });

  it('shows no Served chip while the address is being checked', async () => {
    await address({ sites: [site('s1', { hosts: ['localhost'] })] });
    const result = await screen.findByRole('status');
    await waitFor(() => expect(within(result).getByText('Served')).toBeTruthy());
    fireEvent.change(await screen.findByLabelText('Domain name 1'), { target: { value: 'other.example.com' } });
    expect(within(screen.getByRole('status')).queryByText('Served')).toBeNull();
  });

  it('prints "Public address" once in Advanced', async () => {
    await address({ sites: [site('s1', { hosts: ['localhost'], baseUrl: 'http://localhost:8080' })] });
    await openAdvanced();
    expect(within(await region()).getAllByText('Public address')).toHaveLength(1);
  });
});

describe('a public address that is not one of the domains', () => {
  it('is warned under Public address with a one-click "Use https://<first domain>"', async () => {
    await address({ sites: [site('s1', { hosts: ['www.example.com'], baseUrl: 'http://127.0.0.1:18058' })] });
    await openAdvanced();
    const note = await screen.findByTestId('public-off-domain');
    expect(note.textContent).toContain('The public address is not one of this site’s domains: links, the sitemap and Visit site would point elsewhere.');
    fireEvent.click(within(note).getByRole('button', { name: 'Use http://www.example.com:3000' }));
    expect((screen.getByLabelText('Public address') as HTMLInputElement).value).toBe('http://www.example.com:3000');
    expect(screen.queryByTestId('public-off-domain')).toBeNull();
  });

  it('is not warned when it is on a domain, or when there is no domain', async () => {
    await address({ sites: [site('s1', { hosts: ['www.example.com'], baseUrl: 'https://www.example.com' })] });
    await openAdvanced();
    await screen.findByLabelText('Public address');
    expect(screen.queryByTestId('public-off-domain')).toBeNull();
    unmountSite();
    await address({ sites: [site('s1', { baseUrl: 'https://anything.example.com' })] });
    await openAdvanced();
    await screen.findByLabelText('Public address');
    expect(screen.queryByTestId('public-off-domain')).toBeNull();
  });

  it('is offered in the same save when the domains change: the confirmation says it and the save carries it', async () => {
    const ctx = await address({ sites: [site('s1', { hosts: ['old.example.com'], baseUrl: 'https://old.example.com' })] });
    fireEvent.change(await screen.findByLabelText('Domain name 1'), { target: { value: 'new.example.com' } });
    await waitFor(() => expect(save().disabled).toBe(false), { timeout: 2000 });
    fireEvent.click(save());
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('confirm-public-too').textContent).toBe('The public address changes to http://new.example.com:3000 too, because https://old.example.com is not one of the new domains.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change address' }));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toMatchObject({ hosts: ['new.example.com'], baseUrl: 'http://new.example.com:3000' });
  });
});

describe('the warning on the Address screen points at the switch', () => {
  it('says to turn it on below, or that a domain is needed first', async () => {
    await address({ sites: [site('s1', { hosts: ['www.example.com'], sharesConsoleAddress: true })] });
    expect((await screen.findByTestId('share-console-warning')).textContent).toContain('Turn on “Keep the Console off this address” below.');
    expect(within(screen.getByTestId('share-console-warning')).queryByRole('button')).toBeNull();
    unmountSite();
    await address({ sites: [site('s1', { pathPrefix: '/blog', sharesConsoleAddress: true })] });
    expect((await screen.findByTestId('share-console-warning')).textContent).toContain('give the site a domain of its own first; the switch below stays disabled until then.');
  });
});
