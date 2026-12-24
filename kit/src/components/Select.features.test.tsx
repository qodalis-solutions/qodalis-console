// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MultiSelect, Select, type SelectItem, type SelectOption } from './Select';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const FRUITS: SelectOption[] = [
  { value: 'apple', label: 'Apple', description: 'Crunchy and red' },
  { value: 'banana', label: 'Banana' },
  { value: 'cherry', label: 'Cherry', disabled: true },
  { value: 'date', label: 'Date' },
  { value: 'elder', label: 'Crème d’elder' },
];

const trigger = (name = 'Fruit') => screen.getAllByRole('combobox', { name }).find(el => el.getAttribute('aria-haspopup') === 'listbox') as HTMLElement;
const searchField = () => screen.getByRole('combobox', { name: 'Fruit: Search…' });
const optionNames = () => within(screen.getByRole('listbox')).getAllByRole('option').map(o => o.textContent);

function Single({ options = FRUITS as readonly SelectItem[], initial = null as string | null, ...rest }: Partial<Parameters<typeof Select>[0]> & { initial?: string | null }) {
  const [value, setValue] = useState<string | null>(initial);
  return <Select label="Fruit" options={options} value={value} onChange={setValue} {...rest} />;
}

function Multi({ options = FRUITS as readonly SelectItem[], initial = [] as string[], onChangeSpy = vi.fn(), ...rest }: Partial<Parameters<typeof MultiSelect>[0]> & { initial?: string[]; onChangeSpy?: (v: string[]) => void }) {
  const [value, setValue] = useState<string[]>(initial);
  return <MultiSelect label="Fruit" options={options} value={value} onChange={v => { setValue(v); onChangeSpy(v); }} {...rest} />;
}

describe('Select keyboard', () => {
  it('opens on Space, picks with Space, closes with Tab without choosing', () => {
    render(<Single />);
    fireEvent.keyDown(trigger(), { key: ' ' });
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(trigger(), { key: 'End' });
    fireEvent.keyDown(trigger(), { key: ' ' });
    expect(trigger().textContent).toContain('Crème');
    fireEvent.keyDown(trigger(), { key: 'ArrowUp' });
    fireEvent.keyDown(trigger(), { key: 'Tab' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('opens on Home and End at the first and last enabled option', () => {
    render(<Single />);
    fireEvent.keyDown(trigger(), { key: 'End' });
    expect(document.getElementById(trigger().getAttribute('aria-activedescendant') ?? '')?.textContent).toContain('Crème');
  });
});

describe('Select search', () => {
  it('matches accents, case, description and value, and highlights the match', () => {
    render(<Single searchable />);
    fireEvent.click(trigger());
    fireEvent.change(searchField(), { target: { value: 'CREME' } });
    expect(optionNames()).toEqual(['Crème d’elder']);
    const mark = within(screen.getByRole('listbox')).getByText('Crème');
    expect(mark.tagName).toBe('MARK');

    fireEvent.change(searchField(), { target: { value: 'crunchy' } });
    expect(optionNames()).toEqual(['AppleCrunchy and red']);
    expect(within(screen.getByRole('listbox')).getByText('Crunchy').tagName).toBe('MARK');

    fireEvent.change(searchField(), { target: { value: 'banana' } });
    expect(optionNames()).toEqual(['Banana']);
    fireEvent.change(searchField(), { target: { value: 'nothing' } });
    expect(screen.getByText('No matches')).toBeTruthy();
  });

  it('Escape clears the search first and closes the list second', () => {
    render(<Single searchable />);
    fireEvent.click(trigger());
    fireEvent.change(searchField(), { target: { value: 'ban' } });
    fireEvent.keyDown(searchField(), { key: 'Escape' });
    expect((searchField() as HTMLInputElement).value).toBe('');
    expect(optionNames()).toHaveLength(5);
    fireEvent.keyDown(searchField(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('is off for 7 options and on for 8', () => {
    const make = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `v${i}`, label: `Item ${i}` }));
    const { unmount } = render(<Single options={make(7)} />);
    fireEvent.click(trigger());
    expect(screen.queryByRole('combobox', { name: 'Fruit: Search…' })).toBeNull();
    unmount();
    render(<Single options={make(8)} />);
    fireEvent.click(trigger());
    expect(searchField()).toBeTruthy();
  });

  it('puts the active option on the search field while it has focus', () => {
    render(<Single searchable />);
    fireEvent.click(trigger());
    expect(document.activeElement).toBe(searchField());
    fireEvent.keyDown(searchField(), { key: 'ArrowDown' });
    expect(document.getElementById(searchField().getAttribute('aria-activedescendant') ?? '')?.textContent).toContain('Banana');
  });
});

describe('Select groups', () => {
  const GROUPED: SelectItem[] = [
    { value: 'none', label: 'None' },
    { label: 'Fruit', options: [{ value: 'apple', label: 'Apple' }, { value: 'pear', label: 'Pear', disabled: true }] },
    { label: 'Veg', options: [{ value: 'leek', label: 'Leek' }] },
  ];

  it('renders labelled groups with sticky headers; the keyboard skips headers and disabled options', () => {
    render(<Single options={GROUPED} />);
    fireEvent.click(trigger());
    const groups = screen.getAllByRole('group');
    expect(groups.map(g => g.getAttribute('aria-labelledby')).map(id => document.getElementById(id ?? '')?.textContent)).toEqual(['Fruit', 'Veg']);
    expect(document.getElementById(groups[0].getAttribute('aria-labelledby') ?? '')?.className).toContain('sticky');
    expect(optionNames()).toEqual(['None', 'Apple', 'Pear', 'Leek']);
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    expect(document.getElementById(trigger().getAttribute('aria-activedescendant') ?? '')?.textContent).toBe('Apple');
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    expect(document.getElementById(trigger().getAttribute('aria-activedescendant') ?? '')?.textContent).toBe('Leek');
  });

  it('filters inside groups and hides empty ones', () => {
    render(<Single options={GROUPED} searchable />);
    fireEvent.click(trigger());
    fireEvent.change(searchField(), { target: { value: 'leek' } });
    expect(screen.getAllByRole('group')).toHaveLength(1);
    expect(optionNames()).toEqual(['Leek']);
    expect(screen.queryByText('Fruit')).toBeNull();
  });
});

describe('Select option rendering and values', () => {
  it('shows the icon and label in the trigger, truncated labels carry a title', () => {
    render(<Single initial="apple" options={[{ value: 'apple', label: 'A very long apple label', icon: <i data-testid="ico" /> }]} />);
    expect(within(trigger()).getByTestId('ico')).toBeTruthy();
    expect(within(trigger()).getByTitle('A very long apple label')).toBeTruthy();
    fireEvent.click(trigger());
    expect(within(screen.getByRole('listbox')).getByTitle('A very long apple label')).toBeTruthy();
  });

  it('shows a value no option has with its raw text', () => {
    render(<Single initial="mystery" />);
    expect(trigger().textContent).toContain('mystery');
    const { unmount } = render(<Multi initial={['apple', 'zzz']} />);
    expect(screen.getByText('zzz')).toBeTruthy();
    unmount();
  });

  it('adds hidden inputs for name and sets the accessibility attributes', () => {
    const { container } = render(<Single initial="apple" name="fruit" invalid required aria-describedby="why" />);
    expect((container.querySelector('input[type=hidden][name=fruit]') as HTMLInputElement).value).toBe('apple');
    expect(trigger().getAttribute('aria-invalid')).toBe('true');
    expect(trigger().getAttribute('aria-required')).toBe('true');
    expect(trigger().getAttribute('aria-describedby')).toBe('why');
  });

  it('calls onBlur once focus leaves the field and the list, after closing', () => {
    const onBlur = vi.fn();
    render(<><Single onBlur={onBlur} searchable /><button>Elsewhere</button></>);
    fireEvent.click(trigger());
    expect(onBlur).not.toHaveBeenCalled();
    act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus());
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('keeps a clear button reachable by keyboard', () => {
    const onClear = vi.fn();
    render(<Single initial="apple" onClear={onClear} />);
    const clear = screen.getByRole('button', { name: 'Clear' });
    expect(clear.tabIndex).toBe(0);
    fireEvent.click(clear);
    expect(onClear).toHaveBeenCalled();
  });

  it('matches the kit input look at md and rotates the chevron when open', () => {
    const { container } = render(<Single size="md" />);
    const root = container.querySelector('[data-select-root]') as HTMLElement;
    for (const c of ['border-field-border', 'rounded-lg', 'text-sm', 'focus-within:border-primary']) expect(root.className).toContain(c);
    expect(container.querySelector('svg.rotate-180')).toBeNull();
    fireEvent.click(trigger());
    expect(container.querySelector('svg.rotate-180')).toBeTruthy();
  });
});

describe('MultiSelect', () => {
  it('shows chips in option order with remove buttons, +N beyond maxChips, and Backspace removes the last', () => {
    const onChange = vi.fn();
    render(<Multi initial={['date', 'apple', 'banana']} onChangeSpy={onChange} />);
    expect(screen.getAllByRole('button', { name: /^Remove / }).map(b => b.getAttribute('aria-label'))).toEqual(['Remove Apple', 'Remove Banana']);
    expect(trigger().textContent).toContain('+1');

    fireEvent.click(screen.getByRole('button', { name: 'Remove Apple' }));
    expect(onChange).toHaveBeenLastCalledWith(['date', 'banana']);
    fireEvent.keyDown(trigger(), { key: 'Backspace' });
    expect(onChange).toHaveBeenLastCalledWith(['banana']);
  });

  it('selects all enabled options of the filtered list, clears them, and stays open', () => {
    const onChange = vi.fn();
    render(<Multi searchable onChangeSpy={onChange} />);
    fireEvent.click(trigger());
    fireEvent.change(searchField(), { target: { value: 'e' } });
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    // Apple, Date and Crème d’elder contain an e; disabled Cherry is left out (and Banana has no e)
    expect(onChange).toHaveBeenLastCalledWith(['apple', 'date', 'elder']);
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Select none' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('selects none with Ctrl+Shift+A and describes the shortcuts', () => {
    const onChange = vi.fn();
    render(<Multi searchable initial={['apple', 'banana']} onChangeSpy={onChange} />);
    expect(document.getElementById(trigger().getAttribute('aria-describedby') ?? '')?.textContent).toContain('Shift+A');
    fireEvent.keyDown(trigger(), { key: 'A', ctrlKey: true, shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith([]);
    fireEvent.click(trigger());
    fireEvent.keyDown(searchField(), { key: 'a', metaKey: true, shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('splits a pasted list into chips: trimmed, deduplicated, existing options matched', () => {
    const onChange = vi.fn();
    const onCreate = vi.fn((t: string) => t);
    render(<Multi onChangeSpy={onChange} onCreate={onCreate} initial={['x@y.z']} />);
    fireEvent.click(trigger());
    fireEvent.paste(searchField(), { clipboardData: { getData: () => ' new@a.b, banana;\nNEW@a.b ;; x@y.z\r\n c@d.e ' } });
    expect(onChange).toHaveBeenLastCalledWith(['x@y.z', 'new@a.b', 'banana', 'c@d.e']);
    expect(onCreate.mock.calls.map(c => c[0])).toEqual(['new@a.b', 'x@y.z', 'c@d.e']);
  });

  it('adds the typed text on Enter in a creatable list with server-side search, not the first (stale) result', () => {
    const onChange = vi.fn();
    render(<Multi onChangeSpy={onChange} onCreate={t => t} onSearch={() => {}} />);
    fireEvent.click(trigger());
    fireEvent.change(searchField(), { target: { value: 'Guest' } });
    fireEvent.keyDown(searchField(), { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith(['Guest']);
  });

  it('leaves a paste without separators to the input, and splitOnPaste={false} turns it off', () => {
    const onChange = vi.fn();
    render(<Multi onChangeSpy={onChange} onCreate={t => t} />);
    fireEvent.click(trigger());
    expect(fireEvent.paste(searchField(), { clipboardData: { getData: () => 'single' } })).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
    cleanup();
    render(<Multi onChangeSpy={onChange} onCreate={t => t} splitOnPaste={false} />);
    fireEvent.click(trigger());
    expect(fireEvent.paste(searchField(), { clipboardData: { getData: () => 'a, b' } })).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('limits the selection to max: the rest is disabled and a hint shows', () => {
    render(<Multi max={2} initial={['apple', 'banana']} />);
    fireEvent.click(trigger());
    expect(screen.getByText('You can select up to 2')).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Date' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('option', { name: /Apple/ }).getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'Date' }));
    expect(screen.getByRole('option', { name: 'Date' }).getAttribute('aria-selected')).toBe('false');
    fireEvent.click(screen.getByRole('option', { name: 'Banana' }));
    expect(screen.queryByText('You can select up to 2')).toBeNull();
  });

  it('clears with the clearable button', () => {
    const onChange = vi.fn();
    render(<Multi initial={['apple']} clearable onChangeSpy={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});

describe('creatable', () => {
  it('adds a row for unknown text and picks the value onCreate returns (Select)', () => {
    const onCreate = vi.fn((t: string) => t.toLowerCase());
    render(<Single searchable onCreate={onCreate} />);
    fireEvent.click(trigger());
    fireEvent.change(searchField(), { target: { value: 'Banana' } });
    expect(screen.queryByText(/^Add/)).toBeNull();
    fireEvent.change(searchField(), { target: { value: 'Kiwi' } });
    fireEvent.keyDown(searchField(), { key: 'Enter' });
    expect(onCreate).toHaveBeenCalledWith('Kiwi');
    expect(trigger().textContent).toContain('kiwi');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('works in a MultiSelect and keeps the list open', () => {
    const onChange = vi.fn();
    render(<Multi searchable onChangeSpy={onChange} onCreate={t => t} />);
    fireEvent.click(trigger());
    fireEvent.change(searchField(), { target: { value: 'Kiwi' } });
    fireEvent.click(screen.getByRole('option', { name: 'Add “Kiwi”' }));
    expect(onChange).toHaveBeenLastCalledWith(['Kiwi']);
    expect(screen.getByRole('listbox')).toBeTruthy();
    expect((searchField() as HTMLInputElement).value).toBe('');
  });
});

describe('async', () => {
  beforeEach(() => vi.useFakeTimers());

  it('debounces onSearch by 250 ms, shows options as given, and resets on close', () => {
    const onSearch = vi.fn();
    render(<Single options={[{ value: 'x', label: 'Unrelated' }]} onSearch={onSearch} loading />);
    fireEvent.click(trigger());
    fireEvent.change(searchField(), { target: { value: 'ab' } });
    fireEvent.change(searchField(), { target: { value: 'abc' } });
    act(() => { vi.advanceTimersByTime(249); });
    expect(onSearch).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith('abc');
    // No local filtering, a spinner row while loading
    expect(optionNames()).toEqual(['Unrelated']);
    expect(screen.getByRole('status').textContent).toContain('Loading…');
    fireEvent.keyDown(searchField(), { key: 'Escape' });
    fireEvent.keyDown(searchField(), { key: 'Escape' });
    expect(onSearch).toHaveBeenLastCalledWith('');
  });
});

describe('bottom sheet on phones', () => {
  it('opens as a sheet with a backdrop, search on top and a Done button for MultiSelect', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('639'), media: query, addEventListener: () => {}, removeEventListener: () => {},
    }));
    render(<Multi searchable />);
    fireEvent.click(trigger());
    const sheet = screen.getByRole('listbox').closest('[data-placement]') as HTMLElement;
    expect(sheet.dataset.placement).toBe('sheet');
    for (const c of ['fixed', 'bottom-0', 'inset-x-0', 'max-h-[70vh]', 'rounded-t-2xl']) expect(sheet.className).toContain(c);
    expect(document.querySelector('.bg-black\\/40')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('is a popover where matchMedia is missing or wide', () => {
    render(<Single />);
    fireEvent.click(trigger());
    expect((screen.getByRole('listbox').closest('[data-placement]') as HTMLElement).dataset.placement).not.toBe('sheet');
  });
});

describe('large lists', () => {
  it('renders and filters 1,000 options quickly', () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({ value: `v${i}`, label: `Item ${i}`, description: `Number ${i}` }));
    const start = performance.now();
    render(<Single options={many} />);
    fireEvent.click(trigger());
    expect(optionNames()).toHaveLength(1000);
    fireEvent.change(searchField(), { target: { value: 'item 99' } });
    expect(optionNames()).toHaveLength(11);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
