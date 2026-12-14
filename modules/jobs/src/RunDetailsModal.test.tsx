// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { KitProvider } from '@qodalis/console-kit';
import RunDetailsModal from './RunDetailsModal';
import type { RunSummary } from './runDetails';

const getJobRunLogs = vi.fn();
vi.mock('./api', () => ({ getJobRunLogs: (...args: unknown[]) => getJobRunLogs(...args) }));

const run: RunSummary = {
  id: 'e1', jobId: 'sync', jobName: 'Sync', status: 'failed', startedAt: '2026-11-06T10:00:00Z', completedAt: null,
  duration: 1200, error: 'Connection refused (sho…', retryAttempt: 1,
};

function show(onClose = () => {}) {
  return render(
    <KitProvider locale="en">
      <RunDetailsModal run={run} onClose={onClose} statusBadge={s => <span>{s}</span>} triggerLabel={x => x} />
    </KitProvider>,
  );
}

afterEach(() => {
  cleanup();
  getJobRunLogs.mockReset();
  vi.unstubAllGlobals();
});

describe('RunDetailsModal', () => {
  it('shows the full error from the run (servers that answer the whole run), its attempt and logs, and copies the error', async () => {
    const full = 'Connection refused (shortened in the list)\n  at connect (db.ts:12)';
    const logs = [{ timestamp: '2026-11-06T10:00:00Z', level: 'ERROR', message: 'cannot connect' }];
    getJobRunLogs.mockResolvedValue({
      items: logs, total: 1,
      execution: { ...run, completedAt: '2026-11-06T10:00:01Z', triggerType: 'schedule', error: full, logs },
    });
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });

    show();
    expect(screen.getByText('Connection refused (sho…')).toBeTruthy();
    await act(async () => {});

    expect(getJobRunLogs).toHaveBeenCalledWith('sync', 'e1', { page: 1, size: 20 });
    expect(screen.getByText((_, el) => el?.tagName === 'PRE' && el.textContent === full)).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy(); // attempt: retryAttempt 1 is the second run
    expect(screen.getByText(/cannot connect/)).toBeTruthy();

    await act(async () => { fireEvent.click(screen.getByText('Copy error')); });
    expect(writeText).toHaveBeenCalledWith(full);
    expect(screen.getByText('Copied')).toBeTruthy();
  });

  it('pages the log lines: 20 a page, the next page asked for by number, no pager when they fit', async () => {
    const lines = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ timestamp: 't', level: 'INFO', message: `line ${from + i}` }));
    getJobRunLogs.mockImplementation(async (_job: string, _run: string, q: { page: number; size: number }) => ({
      items: lines((q.page - 1) * q.size, Math.min(q.size, 45 - (q.page - 1) * q.size)), total: 45,
    }));
    show();
    await act(async () => {});
    expect(screen.getByText(/line 0\b/)).toBeTruthy();
    expect(screen.queryByText(/line 20\b/)).toBeNull();
    expect(screen.getByText('1–20 of 45')).toBeTruthy();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Next' })); });
    expect(getJobRunLogs).toHaveBeenLastCalledWith('sync', 'e1', { page: 2, size: 20 });
    expect(screen.getByText(/line 20\b/)).toBeTruthy();
    expect(screen.getByText('21–40 of 45')).toBeTruthy();
  });

  it('shows no pager for a few lines', async () => {
    getJobRunLogs.mockResolvedValue({ items: [{ timestamp: 't', level: 'INFO', message: 'only' }], total: 1 });
    show();
    await act(async () => {});
    expect(screen.getByText(/only/)).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });

  it('keeps the listed error when the run cannot be loaded', async () => {
    getJobRunLogs.mockRejectedValue(new Error('404'));
    show();
    await act(async () => {});
    expect(screen.getByText('Connection refused (sho…')).toBeTruthy();
    expect(screen.getByText(/Could not load the full run \(404\)/)).toBeTruthy();
  });

  it('closes on Escape', () => {
    getJobRunLogs.mockReturnValue(new Promise(() => {}));
    const onClose = vi.fn();
    show(onClose);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
