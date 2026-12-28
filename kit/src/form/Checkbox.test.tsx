// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Checkbox } from './Checkbox';

afterEach(cleanup);

describe('Checkbox', () => {
  it('is a checkbox that reports its state and the next value', () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange} aria-label="Remember" />);
    const box = screen.getByRole('checkbox', { name: 'Remember' }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(onChange.mock.calls).toEqual([[true]]);
  });

  it('is disabled when asked to be', () => {
    render(<Checkbox checked onChange={() => {}} disabled aria-label="x" />);
    expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true);
  });

  it('names itself from the label, describes itself, and a click on the label toggles', () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange} label="Also install" description="On the server too" />);
    const box = screen.getByRole('checkbox', { name: 'Also install' });
    expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent).toBe('On the server too');
    fireEvent.click(screen.getByText('Also install'));
    expect(onChange.mock.calls).toEqual([[true]]);
  });

  it('keeps an explicit aria-label over the label and takes the id', () => {
    render(<Checkbox id="c" checked onChange={() => {}} label="Read-only" aria-label="Read-only 2" />);
    expect(screen.getByRole('checkbox', { name: 'Read-only 2' }).getAttribute('id')).toBe('c');
  });
});
