// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { OutputBlocks, type OutputBlock } from './OutputBlocks';

afterEach(cleanup);

describe('OutputBlocks', () => {
    it('renders a text block', () => {
        render(<OutputBlocks blocks={[{ type: 'text', value: 'Done.', style: 'success' }]} />);
        expect(screen.getByText('Done.')).toBeTruthy();
    });

    it('renders a table with its headers and cells (links by their text, empty cells empty)', () => {
        render(
            <OutputBlocks
                blocks={[{ type: 'table', headers: ['Name', 'Size', 'Tags', 'Doc'], rows: [['a.txt', 12, ['x', 'y'], { text: 'open', url: 'https://e.x' }], ['b.txt', null, [], null]] }]}
            />,
        );
        expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Name', 'Size', 'Tags', 'Doc']);
        const first = screen.getAllByRole('row')[1];
        expect(within(first).getAllByRole('cell').map((c) => c.textContent)).toEqual(['a.txt', '12', 'x, y', 'open']);
        expect(screen.getAllByRole('row')).toHaveLength(3);
    });

    it('renders a key-value block', () => {
        render(<OutputBlocks blocks={[{ type: 'key-value', entries: [{ key: 'Status', value: 'ready' }, { key: 'Count', value: 3 }] }]} />);
        expect(screen.getByText('Status').tagName).toBe('DT');
        expect(screen.getByText('ready').tagName).toBe('DD');
        expect(screen.getByText('3')).toBeTruthy();
    });

    it('renders a code block with its title', () => {
        render(<OutputBlocks blocks={[{ type: 'code', value: 'SELECT 1', language: 'sql', title: 'query' }]} />);
        expect(screen.getByText('query')).toBeTruthy();
        expect(screen.getByText('SELECT 1').closest('pre')).toBeTruthy();
    });

    it('renders a callout with its tone and title', () => {
        render(<OutputBlocks blocks={[{ type: 'callout', tone: 'warning', title: 'Careful', value: 'This deletes data.' }]} />);
        const note = screen.getByRole('note');
        expect(note.getAttribute('data-tone')).toBe('warning');
        expect(within(note).getByText('Careful')).toBeTruthy();
        expect(within(note).getByText('This deletes data.')).toBeTruthy();
    });

    it('marks the added and removed lines of a diff', () => {
        const value = '@@ -1,2 +1,2 @@\n context\n-old line\n+new line';
        const { container } = render(<OutputBlocks blocks={[{ type: 'diff', value, title: 'yaml' }]} />);
        expect(screen.getByText('yaml')).toBeTruthy();
        const kinds = Array.from(container.querySelectorAll('[data-diff]')).map((el) => [el.getAttribute('data-diff'), el.textContent]);
        expect(kinds).toEqual([
            ['hunk', '@@ -1,2 +1,2 @@'],
            ['context', ' context'],
            ['removed', '-old line'],
            ['added', '+new line'],
        ]);
    });

    it('draws a kind it does not know as its text', () => {
        const blocks: OutputBlock[] = [
            { type: 'heading', text: 'A heading' },
            { type: 'list', items: ['one', 'two'] },
            { type: 'something-new', value: 'plain words' },
            { type: 'progress', id: 'p' },
        ];
        const { container } = render(<OutputBlocks blocks={blocks} />);
        expect(screen.getByText('A heading')).toBeTruthy();
        expect(container.textContent).toContain('one\ntwo');
        expect(screen.getByText('plain words')).toBeTruthy();
    });
});
