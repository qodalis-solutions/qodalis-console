// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import SearchBox from './SearchBox';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Host({ onApply }: { onApply: (v: string) => void }) {
  const [q, setQ] = useState('');
  return (
    <>
      <SearchBox value={q} onApply={v => { onApply(v); setQ(v); }} label="Search things" />
      <button onClick={() => setQ('from-url')}>external</button>
    </>
  );
}

describe('SearchBox', () => {
  it('applies the text 300 ms after typing stops, trimmed, once', () => {
    const apply = vi.fn();
    render(<Host onApply={apply} />);
    const box = screen.getByRole('searchbox', { name: 'Search things' });
    fireEvent.change(box, { target: { value: 'ab' } });
    fireEvent.change(box, { target: { value: ' abc ' } });
    act(() => { vi.advanceTimersByTime(299); });
    expect(apply).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith('abc');
  });

  it('applies at once on Enter and on clear, and clear empties the box', () => {
    const apply = vi.fn();
    render(<Host onApply={apply} />);
    const box = screen.getByRole('searchbox') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'rates' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(apply).toHaveBeenLastCalledWith('rates');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(apply).toHaveBeenLastCalledWith('');
    expect(box.value).toBe('');
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('follows the applied value when the page changes it', () => {
    render(<Host onApply={() => undefined} />);
    fireEvent.click(screen.getByText('external'));
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('from-url');
  });

  it('does not apply what is already applied', () => {
    const apply = vi.fn();
    render(<SearchBox value="same" onApply={apply} label="Search" />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'same ' } });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(apply).not.toHaveBeenCalled();
  });

  it('Escape clears the box at once and keeps the key from a page\'s own Escape; on an empty box it leaves the key alone', () => {
    const apply = vi.fn();
    render(<Host onApply={apply} />);
    const box = screen.getByRole('searchbox') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'abc' } });
    act(() => { vi.advanceTimersByTime(300); });
    expect(apply).toHaveBeenLastCalledWith('abc');
    expect(fireEvent.keyDown(box, { key: 'Escape' })).toBe(false);
    expect(box.value).toBe('');
    expect(apply).toHaveBeenLastCalledWith('');
    expect(fireEvent.keyDown(box, { key: 'Escape' })).toBe(true);
  });
});
