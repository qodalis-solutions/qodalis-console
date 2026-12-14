// @vitest-environment jsdom
/** The job edit dialog: Save is disabled while a changed field is invalid, and says which. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { createHarness } from './testHarness';

let server: ReturnType<typeof createHarness> | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
  cleanup();
  vi.restoreAllMocks();
});

const job = {
  id: 'fetch-rates', name: 'Fetch rates', description: 'Pulls rates', group: 'rates', status: 'active', schedule: null, interval: 300_000,
  enabled: true, lastRunAt: null, nextRunAt: null, lastRunDuration: null, overlapPolicy: 'skip', timeout: null, maxRetries: 2, tags: ['bank'],
};

async function openEdit() {
  server = createHarness({
    '/api/v1/qcli/jobs/fetch-rates': job,
    '/api/v1/qcli/jobs/fetch-rates/history': { items: [], total: 0, limit: 20, offset: 0 },
  });
  await server.open('/fetch-rates');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  await screen.findByRole('dialog');
}

const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

describe('job edit dialog', () => {
  it('disables Save while a changed field is invalid, saying which, and enables it when fixed', async () => {
    await openEdit();
    expect(save().disabled).toBe(false);

    fireEvent.change(screen.getByPlaceholderText('30s, 5m, 1h'), { target: { value: '1.5s' } });
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toContain('Interval');
    fireEvent.blur(screen.getByPlaceholderText('30s, 5m, 1h'));
    expect(await screen.findByText(/whole number and a unit/)).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('30s, 5m, 1h'), { target: { value: '10m' } });
    expect(save().disabled).toBe(false);

    fireEvent.change(screen.getByLabelText('Max Retries'), { target: { value: '-1' } });
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Max Retries'), { target: { value: '3' } });
    expect(save().disabled).toBe(false);
  });

  it('sends only the changed fields', async () => {
    await openEdit();
    fireEvent.change(screen.getByPlaceholderText('30s, 5m, 1h'), { target: { value: ' 10M ' } });
    fireEvent.change(screen.getByLabelText('Max Retries'), { target: { value: '0' } });
    await act(async () => fireEvent.click(save()));

    await waitFor(() => expect(server!.fetch.mock.calls.some(([p, init]) => p === '/api/v1/qcli/jobs/fetch-rates' && init?.method === 'PUT')).toBe(true));
    const put = server!.fetch.mock.calls.find(([, init]) => init?.method === 'PUT')!;
    expect(JSON.parse(String(put[1]!.body))).toEqual({ interval: '10m', maxRetries: 0 });
  });

  it('shows a server refusal that is not about a field in the dialog', async () => {
    await openEdit();
    server!.fetch.mockImplementationOnce(async () => new Response(JSON.stringify({ error: 'Job is locked' }), { status: 500, headers: { 'Content-Type': 'application/json' } }));
    fireEvent.change(screen.getByLabelText('Max Retries'), { target: { value: '5' } });
    await act(async () => fireEvent.click(save()));
    expect((await screen.findByRole('alert')).textContent).toContain('Job is locked');
  });
});
