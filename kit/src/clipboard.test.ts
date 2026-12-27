// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from './clipboard';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('copyText', () => {
  it('writes to the clipboard and resolves true', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    expect(await copyText('hello')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('resolves false when the clipboard refuses', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    expect(await copyText('x')).toBe(false);
  });

  it('resolves false when there is no clipboard', async () => {
    vi.stubGlobal('navigator', {});
    expect(await copyText('x')).toBe(false);
  });

  it('falls back to a hidden text area and execCommand("copy") where the clipboard API is missing (plain http)', async () => {
    vi.stubGlobal('navigator', {});
    let copied = '';
    let during: HTMLElement | null = null;
    (document as unknown as { execCommand: (c: string) => boolean }).execCommand = vi.fn((command: string) => {
      during = document.activeElement as HTMLElement;
      copied = (during as HTMLTextAreaElement).value;
      return command === 'copy';
    });
    const before = document.body.appendChild(document.createElement('button'));
    before.focus();
    expect(await copyText('plain http')).toBe(true);
    expect(copied).toBe('plain http');
    expect(during && (during as HTMLElement).tagName).toBe('TEXTAREA');
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(before);
    before.remove();
    delete (document as unknown as { execCommand?: unknown }).execCommand;
  });

  it('also falls back when the clipboard API refuses, and gives false when the fallback fails too', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    (document as unknown as { execCommand: () => boolean }).execCommand = vi.fn(() => false);
    expect(await copyText('x')).toBe(false);
    expect(document.querySelector('textarea')).toBeNull();
    delete (document as unknown as { execCommand?: unknown }).execCommand;
  });

  it('resolves false when writing throws synchronously', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => { throw new Error('blocked'); } } });
    expect(await copyText('x')).toBe(false);
  });
});
