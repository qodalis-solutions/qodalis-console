// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob } from './download';

afterEach(() => vi.restoreAllMocks());

describe('downloadBlob', () => {
  it('clicks a temporary download link for an object URL, then removes it and revokes the URL', () => {
    const create = vi.fn().mockReturnValue('blob:abc');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const seen: { href: string; download: string; inDocument: boolean }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      seen.push({ href: this.href, download: this.download, inDocument: this.isConnected });
    });
    const blob = new Blob(['a,b'], { type: 'text/csv' });
    // (the URL is revoked later: see the next test)
    downloadBlob(blob, 'result.csv');
    expect(create).toHaveBeenCalledWith(blob);
    expect(seen).toEqual([{ href: 'blob:abc', download: 'result.csv', inDocument: true }]);
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('revokes the URL a moment later, not in the turn of the click (older browsers drop such downloads)', () => {
    vi.useFakeTimers();
    try {
      const revoke = vi.fn();
      Object.assign(URL, { createObjectURL: () => 'blob:late', revokeObjectURL: revoke });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      downloadBlob(new Blob(['x']), 'a.txt');
      expect(revoke).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(revoke).toHaveBeenCalledWith('blob:late');
    } finally {
      vi.useRealTimers();
    }
  });
});
