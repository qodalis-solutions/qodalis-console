// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import ButtonGroup from './ButtonGroup';

afterEach(cleanup);

describe('ButtonGroup', () => {
  it('is a labelled group of buttons, one per item, that call their action', () => {
    const run = vi.fn();
    render(<ButtonGroup label="Actions for sync" items={[
      { key: 'run', label: 'Run', onClick: run, tone: 'primary' },
      { key: 'stop', label: 'Stop', onClick: () => {}, tone: 'danger' },
    ]} />);
    const group = screen.getByRole('group', { name: 'Actions for sync' });
    expect(within(group).getAllByRole('button').map(b => b.textContent)).toEqual(['Run', 'Stop']);
    fireEvent.click(within(group).getByRole('button', { name: 'Run' }));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('names icon-only segments and shows the label as a tooltip', () => {
    render(<ButtonGroup label="g" labels="never" items={[{ key: 'run', label: 'Run', icon: <svg />, onClick: () => {} }]} />);
    const button = screen.getByRole('button', { name: 'Run' });
    expect(button.getAttribute('title')).toBe('Run');
  });

  it('disables a segment that is disabled or loading, marking the loading one busy', () => {
    const run = vi.fn();
    render(<ButtonGroup label="g" items={[
      { key: 'run', label: 'Run', onClick: run, loading: true },
      { key: 'stop', label: 'Stop', onClick: () => {}, disabled: true },
      { key: 'pause', label: 'Pause', onClick: () => {} },
    ]} />);
    const runButton = screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement;
    expect(runButton.disabled).toBe(true);
    expect(runButton.getAttribute('aria-busy')).toBe('true');
    expect((screen.getByRole('button', { name: 'Stop' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Pause' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(runButton);
    expect(run).not.toHaveBeenCalled();
  });

  it('renders nothing without items', () => {
    const { container } = render(<ButtonGroup label="g" items={[]} />);
    expect(container.innerHTML).toBe('');
  });

  it('puts the overflow actions in a "More actions" menu segment at the end', () => {
    const remove = vi.fn();
    render(<ButtonGroup label="Actions for run 7" labels="never" items={[{ key: 'logs', label: 'Logs', onClick: () => {} }]}
      overflow={[{ key: 'delete', label: 'Delete', tone: 'danger', onSelect: remove }]} />);
    const group = screen.getByRole('group', { name: 'Actions for run 7' });
    const more = within(group).getByRole('button', { name: 'More actions' });
    expect(within(group).getAllByRole('button').at(-1)).toBe(more);
    expect(more.getAttribute('aria-haspopup')).toBe('menu');
    fireEvent.click(more);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('shows only the menu when every action overflows, and names segments by ariaLabel', () => {
    render(<ButtonGroup label="g" items={[{ key: 'revoke', label: 'Revoke', ariaLabel: 'Revoke ci-token', onClick: () => {} }]} />);
    expect(screen.getByRole('button', { name: 'Revoke ci-token' }).textContent).toBe('Revoke');
    cleanup();
    render(<ButtonGroup label="g" items={[]} overflow={[{ key: 'x', label: 'X', onSelect: () => {} }]} />);
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy();
  });

  it('marks toggle segments pressed', () => {
    render(<ButtonGroup label="g" items={[{ key: 'pause', label: 'Pause', pressed: true, onClick: () => {} }, { key: 'clear', label: 'Clear', onClick: () => {} }]} />);
    expect(screen.getByRole('button', { name: 'Pause' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Clear' }).getAttribute('aria-pressed')).toBeNull();
  });

  it('shows an item title as the segment tooltip, winning over the label tooltip', () => {
    render(<ButtonGroup label="g" labels="never" items={[
      { key: 'stop', label: 'Stop', onClick: () => {}, disabled: true, title: 'Nothing is running' },
      { key: 'run', label: 'Run', onClick: () => {} },
    ]} />);
    expect(screen.getByRole('button', { name: 'Stop' }).getAttribute('title')).toBe('Nothing is running');
    expect(screen.getByRole('button', { name: 'Run' }).getAttribute('title')).toBe('Run');
  });

  it('uses an item title even when the labels are always shown', () => {
    render(<ButtonGroup label="g" items={[{ key: 'a', label: 'Remove', onClick: () => {}, disabled: true, title: 'Used by 2 containers' }]} />);
    expect(screen.getByRole('button', { name: 'Remove' }).getAttribute('title')).toBe('Used by 2 containers');
  });

  it('styles a disabled segment neutral and muted whatever its tone', () => {
    render(<ButtonGroup label="g" items={[
      { key: 'start', label: 'Start', tone: 'success', onClick: () => {}, disabled: true },
      { key: 'rm', label: 'Remove', tone: 'danger', onClick: () => {}, disabled: true },
      { key: 'ok', label: 'Stop', tone: 'danger', onClick: () => {} },
    ]} />);
    for (const name of ['Start', 'Remove']) {
      const cls = screen.getByRole('button', { name }).className;
      expect(cls).toContain('text-subtle');
      expect(cls).not.toMatch(/text-success|text-error|hover:bg-/);
    }
    expect(screen.getByRole('button', { name: 'Stop' }).className).toContain('text-error');
  });
});

describe('ButtonGroup ghost', () => {
  it('draws the "⋯" button 32px with no frame or background, and a 44px touch area', () => {
    render(<ButtonGroup label="Actions" items={[]} overflow={[{ key: 'a', label: 'A', onSelect: () => {} }]} ghost />);
    const group = screen.getByRole('group', { name: 'Actions' });
    expect(group.className).not.toContain('border');
    const more = within(group).getByRole('button', { name: 'More actions' });
    expect(more.className).toContain('h-8');
    expect(more.className).toContain('w-8');
    expect(more.className).toContain('after:-inset-1.5');
    expect(more.className).not.toContain('bg-control ');
  });
});
