// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import SplitButton from './SplitButton';

afterEach(cleanup);

describe('SplitButton', () => {
  it('runs the main action from the first half and opens the menu from the arrow half, which is named', () => {
    const main = vi.fn();
    const other = vi.fn();
    render(<SplitButton onClick={main} menuLabel="More save options" items={[{ key: 'as', label: 'Save as…', onSelect: other }]}>Save</SplitButton>);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(main).toHaveBeenCalledTimes(1);
    const arrow = screen.getByRole('button', { name: 'More save options' });
    expect(arrow.getAttribute('aria-haspopup')).toBe('menu');
    fireEvent.click(arrow);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Save as…' }));
    expect(other).toHaveBeenCalledTimes(1);
    expect(main).toHaveBeenCalledTimes(1);
  });

  it('names the group (the action\'s title, else the menu label)', () => {
    const { rerender } = render(<SplitButton onClick={() => {}} menuLabel="More save options" items={[]}>Save</SplitButton>);
    expect(screen.getByRole('group', { name: 'More save options' })).toBeTruthy();
    rerender(<SplitButton onClick={() => {}} title="Save the query" menuLabel="More save options" items={[]}>Save</SplitButton>);
    expect(screen.getByRole('group', { name: 'Save the query' })).toBeTruthy();
  });

  it('disables both halves together and does not open the menu', () => {
    render(<SplitButton disabled onClick={() => {}} menuLabel="More" items={[{ key: 'a', label: 'A', onSelect: () => {} }]}>Save</SplitButton>);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    const arrow = screen.getByRole('button', { name: 'More' }) as HTMLButtonElement;
    expect(arrow.disabled).toBe(true);
    fireEvent.click(arrow);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
