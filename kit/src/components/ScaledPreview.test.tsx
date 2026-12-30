// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ScaledPreview } from './ScaledPreview';

afterEach(cleanup);

describe('ScaledPreview', () => {
  it('lays the page out at the desktop width, offers the devices, and keeps the sandbox it was given', () => {
    render(<ScaledPreview html="<p>hi</p>" sandbox="allow-scripts" title="Page" devices={['desktop', 'tablet', 'phone']} />);
    const frame = screen.getByTitle('Page') as HTMLIFrameElement;
    expect(frame.style.width).toBe('1280px');
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    fireEvent.click(screen.getByRole('button', { name: 'Tablet' }));
    expect(frame.style.width).toBe('820px');
    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    expect(frame.style.width).toBe('390px');
    expect(screen.getByRole('button', { name: 'Phone' }).getAttribute('aria-pressed')).toBe('true');
  });
});
