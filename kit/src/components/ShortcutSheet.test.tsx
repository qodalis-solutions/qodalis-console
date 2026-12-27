// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ShortcutSheet from './ShortcutSheet';
import type { ShortcutBinding } from '../shortcuts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

function platform(name: string) {
  vi.stubGlobal('navigator', { platform: name, userAgent: name });
}

describe('ShortcutSheet', () => {
  const bindings: ShortcutBinding[] = [
    { keys: 'Mod+Enter', label: 'Run the query', run: () => {} },
    { keys: '?', label: 'Show shortcuts', run: () => {} },
  ];

  it('lists each label with its keys in kbd elements inside a dialog', () => {
    platform('Linux');
    const onClose = vi.fn();
    render(<ShortcutSheet open onClose={onClose} bindings={bindings} title="Keyboard shortcuts" />);
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(dialog.textContent).toContain('Run the query');
    expect(Array.from(dialog.querySelectorAll('kbd')).map(k => k.textContent)).toEqual(['Ctrl', 'Enter', '?']);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('renders nothing while closed', () => {
    render(<ShortcutSheet open={false} onClose={() => {}} bindings={bindings} title="Keyboard shortcuts" />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
