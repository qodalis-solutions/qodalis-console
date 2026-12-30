// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ListTable, ListToolbar, NameCell, RelTime, Screen, Section } from './layout';

afterEach(cleanup);

describe('Screen', () => {
  it('limits a list screen to 1200px and a form screen to 880px, left-aligned', () => {
    render(<><Screen width="list"><i data-testid="a" /></Screen><Screen width="form"><i data-testid="b" /></Screen></>);
    const list = screen.getByTestId('a').parentElement!;
    const form = screen.getByTestId('b').parentElement!;
    expect(list.className).toContain('max-w-[1200px]');
    expect(form.className).toContain('max-w-[880px]');
    expect(list.className).not.toContain('mx-auto');
    expect(list.className).toContain('space-y-4');
    expect(form.className).toContain('space-y-6');
  });

  it('takes the 24px section gap on a list screen when asked', () => {
    render(<Screen width="list" gap="sections"><i data-testid="a" /></Screen>);
    expect(screen.getByTestId('a').parentElement!.className).toContain('space-y-6');
  });
});

describe('ListToolbar', () => {
  it('puts the controls first and the hint in muted small text under them, not beside the button', () => {
    render(<ListToolbar hint="One line of help"><button type="button">New</button></ListToolbar>);
    const hint = screen.getByText('One line of help');
    expect(hint.className).toContain('text-xs');
    expect(hint.className).toContain('text-muted');
    expect(screen.getByRole('button', { name: 'New' }).parentElement!.contains(hint)).toBe(false);
    expect(screen.getByRole('button', { name: 'New' }).compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows no hint line without a hint', () => {
    const { container } = render(<ListToolbar><button type="button">New</button></ListToolbar>);
    expect(container.querySelector('p')).toBeNull();
  });
});

describe('Section', () => {
  it('has 16px of padding (20px for settings), a 12px radius, a title and one line under it', () => {
    render(<><Section title="Lists" description="Under the title">x</Section><Section title="Form" settings>y</Section></>);
    const plain = screen.getByRole('region', { name: 'Lists' });
    expect(plain.className).toContain('p-4');
    expect(plain.className).toContain('rounded-xl');
    expect(screen.getByRole('region', { name: 'Form' }).className).toContain('p-5');
    expect(screen.getByRole('heading', { name: 'Lists' })).toBeTruthy();
    expect(screen.getByText('Under the title').className).toContain('text-muted');
  });
});

describe('ListTable', () => {
  it('shows a header row and rows with a 52px height, centred cells and a hover background', () => {
    render(<ListTable data={[{ id: '1', name: 'One' }]} keyExtractor={r => r.id} columns={[{ key: 'name', header: 'Name' }, { key: 'id', header: 'Id' }]} />);
    expect(screen.getByRole('columnheader', { name: 'Name' }).className).toContain('uppercase');
    const cells = screen.getAllByRole('cell');
    expect(cells[0].className).toContain('h-[52px]');
    expect(cells.every(c => c.className.includes('align-middle'))).toBe(true);
    expect(screen.getByText('One').closest('tr')!.className).toContain('hover:bg-control-hover');
    expect(screen.getByText('One').closest('tr')!.className).toContain('border-b');
  });
});

describe('NameCell', () => {
  it('keeps the name and its badges on one inline-flex line with an 8px gap, centred', () => {
    render(<NameCell><span>Name</span><span>Badge</span></NameCell>);
    const line = screen.getByText('Name').parentElement!;
    expect(line.className).toContain('inline-flex');
    expect(line.className).toContain('items-center');
    expect(line.className).toContain('gap-2');
    expect(line.contains(screen.getByText('Badge'))).toBe(true);
  });
});

describe('RelTime', () => {
  it('shows a relative time with the full date in the tooltip', () => {
    const iso = new Date(Date.now() - 3 * 86400_000).toISOString();
    render(<RelTime iso={iso} />);
    const time = document.querySelector('time')!;
    expect(time.getAttribute('datetime')).toBe(iso);
    expect(time.getAttribute('title')).toBeTruthy();
    expect(time.textContent).toMatch(/3 days ago|days ago/);
    expect(time.getAttribute('title')).not.toBe(time.textContent);
  });
});
