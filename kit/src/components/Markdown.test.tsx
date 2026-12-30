// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Markdown } from './Markdown';
import { consoleHref } from './consoleHref';

// jsdom cannot navigate: a click the page left to the browser is stopped here, after the page's own handlers
const stopNavigation = (e: Event) => e.preventDefault();
beforeEach(() => document.addEventListener('click', stopNavigation));
afterEach(() => {
    document.removeEventListener('click', stopNavigation);
    cleanup();
});

describe('Markdown', () => {
    it('renders GFM tables and code', () => {
        render(<Markdown>{'| a | b |\n|---|---|\n| 1 | 2 |\n\n`inline`\n\n```\nblock\n```'}</Markdown>);
        expect(screen.getByRole('table')).toBeTruthy();
        expect(screen.getByRole('columnheader', { name: 'a' })).toBeTruthy();
        expect(screen.getByRole('cell', { name: '2' })).toBeTruthy();
        expect(screen.getByText('inline').tagName).toBe('CODE');
        expect(screen.getByText('block').closest('pre')).toBeTruthy();
    });

    it('opens an internal link through onNavigate', () => {
        const onNavigate = vi.fn();
        render(<Markdown onNavigate={onNavigate}>{'[the run](/x/flows/runs/9)'}</Markdown>);
        const link = screen.getByRole('link', { name: 'the run' });
        expect(link.getAttribute('target')).toBeNull();
        const notPrevented = fireEvent.click(link);
        expect(onNavigate).toHaveBeenCalledWith('/x/flows/runs/9');
        expect(notPrevented).toBe(false);
    });

    it('opens an external link in a new tab with rel="noreferrer"', () => {
        const onNavigate = vi.fn();
        render(<Markdown onNavigate={onNavigate}>{'[docs](https://example.com/a)'}</Markdown>);
        const link = screen.getByRole('link', { name: 'docs' });
        expect(link.getAttribute('href')).toBe('https://example.com/a');
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noreferrer');
        fireEvent.click(link);
        expect(onNavigate).not.toHaveBeenCalled();
    });

    it('shows raw HTML as text and does not keep a script link or an image from another host', () => {
        const { container } = render(<Markdown>{'<b>bold</b> <img src=x onerror=alert(1)>\n\n[bad](javascript:alert(1))\n\n![pic](https://example.com/p.png)'}</Markdown>);
        expect(container.querySelector('b')).toBeNull();
        expect(container.querySelector('img')).toBeNull();
        expect(container.textContent).toContain('<b>bold</b>');
        expect(screen.queryByRole('link', { name: 'bad' })).toBeNull();
        expect(screen.getByRole('link', { name: 'pic' }).getAttribute('href')).toBe('https://example.com/p.png');
    });

    it('takes extra remark plugins and a class', () => {
        const { container } = render(<Markdown className="extra" remarkPlugins={[]}>{'text'}</Markdown>);
        expect(container.querySelector('.extra')).toBeTruthy();
    });

    it('puts the Console base address in an internal link, and leaves modified clicks to the browser', () => {
        window.history.replaceState(null, '', '/qd/admin/x/ai/chat');
        const onNavigate = vi.fn();
        render(<Markdown onNavigate={onNavigate}>{'[the run](/x/flows/runs/9)'}</Markdown>);
        const link = screen.getByRole('link', { name: 'the run' });
        expect(link.getAttribute('href')).toBe('/qd/admin/x/flows/runs/9');
        for (const mod of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) fireEvent.click(link, mod);
        expect(onNavigate).not.toHaveBeenCalled();
        fireEvent.click(link);
        expect(onNavigate).toHaveBeenCalledWith('/x/flows/runs/9');
        window.history.replaceState(null, '', '/');
    });

    it('shows an internal link as plain text without onNavigate', () => {
        render(<Markdown>{'[the run](/x/flows/runs/9)'}</Markdown>);
        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.getByText('the run')).toBeTruthy();
    });

    it('finds the base of a Console page route', () => {
        expect(consoleHref('/plugins/weather', '/qd/admin/plugins/foo')).toBe('/qd/admin/plugins/weather');
        expect(consoleHref('/plugins/weather', '/plugins/foo')).toBe('/plugins/weather');
        expect(consoleHref('/x/a', '/base/x/b/c')).toBe('/base/x/a');
    });
});
