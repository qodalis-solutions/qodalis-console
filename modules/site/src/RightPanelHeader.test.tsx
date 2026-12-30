// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import RightPanelHeader, { type RightTabItem } from './editor/RightPanelHeader';

afterEach(cleanup);

const TABS: RightTabItem[] = [{ id: 'content', label: 'Content' }, { id: 'style', label: 'Style', errorLabel: 'Style (has errors)' }, { id: 'advanced', label: 'Advanced' }];

function Host({ tabs = TABS }: { tabs?: RightTabItem[] }) {
  const [active, setActive] = useState('content');
  return <RightPanelHeader type="hero" title="Hero" subtitle="hero" badge="Read only" tabs={tabs} active={active} onChange={setActive} label="Block settings" />;
}

describe('RightPanelHeader', () => {
  it('says under the title where a block\'s script runs, only when given', () => {
    const { rerender } = render(<RightPanelHeader type="hero" title="Hero" />);
    expect(screen.queryByTestId('right-note')).toBeNull();
    rerender(<RightPanelHeader type="hero" title="Hero" note="This block's script runs in the preview and on the site, not while editing." />);
    expect(screen.getByTestId('right-note').textContent).toBe("This block's script runs in the preview and on the site, not while editing.");
  });

  it('shows the icon, the name, the type and the read-only chip', () => {
    render(<Host />);
    expect(screen.getByRole('heading', { name: 'Hero' })).toBeTruthy();
    expect(screen.getByTestId('right-tile').querySelector('[data-icon="hero"]')).toBeTruthy();
    expect(screen.getByTestId('right-subtitle').textContent).toBe('hero');
    expect(screen.getByTestId('right-badge').textContent).toBe('Read only');
  });

  it('keeps the marker of the tab with errors, named for assistive technology', () => {
    render(<Host />);
    expect(screen.getByTestId('tab-error-style').className).toContain('bg-error');
    expect(screen.getByRole('tab', { name: 'Style (has errors)' })).toBeTruthy();
    expect(screen.queryByTestId('tab-error-content')).toBeNull();
  });

  it('is a segmented control of equal parts with one tab stop and arrows, Home and End', () => {
    render(<Host />);
    const list = screen.getByRole('tablist', { name: 'Block settings' });
    expect(list.style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))');
    const tabs = within(list).getAllByRole('tab');
    expect(tabs.map(t => t.tabIndex)).toEqual([0, -1, -1]);
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs.map(t => t.tabIndex)).toEqual([-1, 0, -1]);
    fireEvent.keyDown(tabs[1], { key: 'End' });
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tabs[2], { key: 'ArrowRight' });
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tabs[0], { key: 'ArrowLeft' });
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tabs[2], { key: 'Home' });
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].className).toContain('bg-primary');
    expect(tabs[0].className).toContain('text-on-primary');
  });

  it('is the page header without tabs: a doc tile instead of a block icon', () => {
    render(<RightPanelHeader title="Page" titleSuffix="settings" subtitle="About us" />);
    expect(screen.getByRole('heading', { name: 'Page settings' })).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByTestId('right-tile').querySelector('[data-icon]')).toBeNull();
    expect(screen.getByTestId('right-tile').querySelector('svg')).toBeTruthy();
    expect(screen.getByTestId('right-header').className).toContain('sticky');
  });
});
