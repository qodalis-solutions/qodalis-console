// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Switch } from './Switch';

afterEach(cleanup);

describe('Switch', () => {
  it('is a switch that reports its state', () => {
    const { rerender } = render(<Switch checked={false} onChange={() => {}} aria-label="Read only" />);
    expect(screen.getByRole('switch', { name: 'Read only' }).getAttribute('aria-checked')).toBe('false');
    rerender(<Switch checked onChange={() => {}} aria-label="Read only" />);
    expect(screen.getByRole('switch', { name: 'Read only' }).getAttribute('aria-checked')).toBe('true');
  });

  it('calls onChange with the next value on click', () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} aria-label="x" />);
    fireEvent.click(screen.getByRole('switch'));
    expect(onChange.mock.calls).toEqual([[true]]);
  });

  it('is a focusable native button, so Space and Enter toggle it', () => {
    render(<Switch checked onChange={() => {}} aria-label="x" />);
    const control = screen.getByRole('switch');
    expect(control.tagName).toBe('BUTTON');
    expect(control.getAttribute('type')).toBe('button');
    control.focus();
    expect(document.activeElement).toBe(control);
    expect(control.getAttribute('tabindex')).not.toBe('-1');
  });

  it('does nothing when disabled', () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} disabled aria-label="x" />);
    const control = screen.getByRole('switch');
    expect((control as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(control);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('names itself from the label, and a click on the label toggles', () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="Enabled" description="Runs on a schedule" />);
    const control = screen.getByRole('switch', { name: 'Enabled' });
    expect(document.getElementById(control.getAttribute('aria-describedby')!)?.textContent).toBe('Runs on a schedule');
    fireEvent.click(screen.getByText('Enabled'));
    expect(onChange.mock.calls).toEqual([[true]]);
  });

  it('uses the given id and aria-labelledby', () => {
    render(<><span id="n">Name</span><Switch id="sw" checked={false} onChange={() => {}} aria-labelledby="n" /></>);
    const control = screen.getByRole('switch', { name: 'Name' });
    expect(control.getAttribute('id')).toBe('sw');
  });

  it('is not a submit button', () => {
    render(<Switch checked={false} onChange={() => {}} aria-label="x" />);
    expect(screen.getByRole('switch').getAttribute('type')).toBe('button');
  });
});
