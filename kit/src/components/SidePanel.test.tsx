// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import SidePanel from './SidePanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(open = true) {
  const onClose = vi.fn();
  render(
    <>
      <button type="button">Page button</button>
      <SidePanel open={open} onClose={onClose} title="Row details" actions={<button type="button">Save</button>}>
        <input aria-label="Field" />
      </SidePanel>
    </>,
  );
  return { onClose };
}

function phone() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {},
  }));
}

describe('SidePanel', () => {
  it('renders nothing while closed', () => {
    setup(false);
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is a named, non-modal complementary region on wide screens, and the page stays usable', () => {
    setup();
    const panel = screen.getByRole('complementary', { name: 'Row details' });
    expect(panel.querySelector('input')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Page button' }).closest('[aria-hidden="true"]')).toBeNull();
  });

  it('closes with its button and with Escape from inside, not from outside', () => {
    const { onClose } = setup();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Page button' }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Field' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('opens as a full-screen dialog on a phone', () => {
    phone();
    const { onClose } = setup();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Row details' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });
});
