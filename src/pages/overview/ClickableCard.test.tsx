// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import ClickableCard from './ClickableCard';

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderCard() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <ClickableCard to="/x/jobs" label="Jobs card"><p>some text to select</p></ClickableCard>
      <p>outside text</p>
      <Where />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ClickableCard', () => {
  it('opens its page on a click', () => {
    renderCard();
    fireEvent.click(screen.getByRole('link', { name: 'Jobs card' }));
    expect(screen.getByTestId('where').textContent).toBe('/x/jobs');
  });

  it('does not navigate when the click ends a text selection inside the card', () => {
    renderCard();
    const range = document.createRange();
    range.selectNodeContents(screen.getByText('some text to select'));
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    expect(selection.isCollapsed).toBe(false);
    fireEvent.click(screen.getByText('some text to select'));
    expect(screen.getByTestId('where').textContent).toBe('/');
    selection.removeAllRanges();
  });

  it('navigates when the selection is elsewhere on the page', () => {
    renderCard();
    const range = document.createRange();
    range.selectNodeContents(screen.getByText('outside text'));
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    fireEvent.click(screen.getByRole('link', { name: 'Jobs card' }));
    expect(screen.getByTestId('where').textContent).toBe('/x/jobs');
    selection.removeAllRanges();
  });
});
