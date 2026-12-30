// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite, ALL } from './test/mount';
import { site } from './test/server';

afterEach(unmountSite);

function open(path: string, maintenance: { message: string } | null = null, permissions = ALL) {
  const s = site('s1', { homePageId: 'p1', maintenance });
  const calls: Array<{ method: string; route: string; body: unknown }> = [];
  const override = (method: string, route: string, body: unknown) => {
    if (method === 'POST' && route === '/sites/s1/maintenance') {
      calls.push({ method, route, body });
      const b = body as { on: boolean; message?: string };
      s.maintenance = b.on ? { message: b.message ?? '' } : null;
      return json({ siteId: 's1', maintenance: b.on, message: b.on ? b.message ?? '' : '' });
    }
    return undefined;
  };
  return renderSite(path, { sites: [s], override }, permissions).then(r => ({ ...r, calls, s }));
}

describe('Maintenance mode of one site', () => {
  it('turns it on after a confirmation, with the message', async () => {
    const { calls, s } = await open('/s1?tab=settings');
    const card = await screen.findByTestId('maintenance');
    fireEvent.change(within(card).getByLabelText('Message for visitors'), { target: { value: 'Back at noon' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Turn on maintenance mode' }));
    const confirm = await screen.findByRole('dialog');
    expect(within(confirm).getByText(/Visitors of Site s1 will see a maintenance page/)).toBeTruthy();
    expect(calls).toHaveLength(0);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Turn on maintenance mode' }));
    await waitFor(() => expect(calls).toEqual([{ method: 'POST', route: '/sites/s1/maintenance', body: { on: true, message: 'Back at noon' } }]));
    expect(s.maintenance).toEqual({ message: 'Back at noon' });
    // the header carries the chip once the site is read again
    expect(await screen.findAllByText('Maintenance')).not.toHaveLength(0);
    expect(await within(await screen.findByTestId('maintenance')).findByRole('button', { name: 'Turn off' })).toBeTruthy();
  });

  it('shows the chip and the banner while it is on, and turns it off from the settings', async () => {
    const { calls } = await open('/s1', { message: 'Back at noon' });
    const banner = await screen.findByTestId('maintenance-banner');
    expect(within(banner).getByText('Visitors see a maintenance page')).toBeTruthy();
    expect(within(banner).getByText('Back at noon')).toBeTruthy();
    expect(screen.getAllByText('Maintenance').length).toBeGreaterThan(0);
    fireEvent.click(within(banner).getByRole('button', { name: 'Manage' }));
    const card = await screen.findByTestId('maintenance');
    expect((within(card).getByLabelText('Message for visitors') as HTMLTextAreaElement).value).toBe('Back at noon');
    const save = within(card).getByRole('button', { name: 'Save message' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(within(card).getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(calls[0].body).toEqual({ on: false, message: '' }));
    await waitFor(() => expect(screen.queryByTestId('maintenance-banner')).toBeNull());
  });

  it('says nothing about maintenance when it is off, and is read-only without site:admin', async () => {
    await open('/s1');
    await screen.findByRole('heading', { name: 'Site s1' });
    expect(screen.queryByTestId('maintenance-banner')).toBeNull();
    unmountSite();
    await open('/s1?tab=settings', { message: 'x' }, ['site:read', 'site:design']);
    const card = await screen.findByTestId('maintenance');
    expect(within(card).getByText(/Only an administrator/)).toBeTruthy();
    expect(within(card).queryByRole('button', { name: 'Turn off' })).toBeNull();
    expect((within(card).getByLabelText('Message for visitors') as HTMLTextAreaElement).disabled).toBe(true);
  });
});
