// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MediaPickerHost, pickMedia } from './pickMedia';

vi.mock('../mediaFiles', () => ({
  FilesPickDialog: (p: { kind: string; onClose: () => void; onLinked: (media: unknown[]) => void }) => (
    <div role="dialog" data-kind={p.kind}>
      <button onClick={() => p.onLinked([{ id: 'm2', name: 'two.png' }])}>choose two</button>
      <button onClick={() => p.onClose()}>close</button>
    </div>
  ),
}));
vi.mock('../i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }));

afterEach(cleanup);

describe('pickMedia', () => {
  it('resolves null when no editor is mounted', async () => {
    await expect(pickMedia('image')).resolves.toBeNull();
  });

  it('opens the picker for images and resolves with the item linked from Files', async () => {
    render(<MediaPickerHost siteId="s1" />);
    expect(screen.queryByRole('dialog')).toBeNull();
    let result!: Promise<unknown>;
    act(() => {
      result = pickMedia('image');
    });
    expect(screen.getByRole('dialog').getAttribute('data-kind')).toBe('image');
    act(() => screen.getByText('choose two').click());
    await expect(result).resolves.toEqual({ id: 'm2', name: 'two.png' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('resolves null when the dialog is closed without a choice, and a second request closes the first', async () => {
    render(<MediaPickerHost siteId="s1" />);
    let first!: Promise<unknown>;
    let second!: Promise<unknown>;
    act(() => {
      first = pickMedia('image');
    });
    act(() => {
      second = pickMedia('image');
    });
    await expect(first).resolves.toBeNull();
    act(() => screen.getByText('close').click());
    await expect(second).resolves.toBeNull();
  });

  it('stops serving requests when the host is unmounted', async () => {
    const view = render(<MediaPickerHost siteId="s1" />);
    view.unmount();
    await expect(pickMedia('image')).resolves.toBeNull();
  });
});
