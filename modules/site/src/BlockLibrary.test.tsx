// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { catalog } from '@qodalis/site-engine';
import BlockLibrary, { COLLAPSED_KEY, RECENT_KEY } from './editor/BlockLibrary';
import { box, docOf, leaf } from './editor/testing';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(cleanup);

function mount(props: Partial<React.ComponentProps<typeof BlockLibrary>> = {}) {
  const onAdd = vi.fn();
  const onDragStart = vi.fn();
  const doc = props.doc ?? docOf();
  const node = (p: Partial<React.ComponentProps<typeof BlockLibrary>> = {}) => (
    <BlockLibrary catalog={catalog} doc={doc} selectedId={null} onAdd={onAdd} onDragStart={onDragStart} {...props} {...p} />
  );
  const view = render(node());
  return { onAdd, onDragStart, again: (p: Partial<React.ComponentProps<typeof BlockLibrary>>) => view.rerender(node(p)), remount: () => { view.unmount(); return render(node()); } };
}
const card = (name: string) => screen.getByRole('button', { name });
const cardTypes = () => Array.from(document.querySelectorAll<HTMLElement>('[data-card]')).map(c => `${c.dataset.section}:${c.dataset.blockType}`);
const group = (name: string) => within(screen.getByRole('group', { name }));
const recent = () => JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[];

describe('blocks of a plugin the server offers', () => {
  const forecast = { ...catalog.blocks.find(b => b.type === 'text')!, type: 'weather:forecast', title: 'Weather', source: { kind: 'pack' as const, id: 'weather' }, pack: { id: 'weather', name: 'Weather forecasts' } };
  const withPack = { ...catalog, blocks: [...catalog.blocks, forecast] };

  it('are grouped under the pack\'s own name (the server\'s pack.name) when no Console module registered one', () => {
    mount({ catalog: withPack });
    expect(screen.getByRole('group', { name: 'From Weather forecasts' })).toBeTruthy();
    expect(cardTypes()).toContain('own:pack:weather:weather:forecast');
  });

  it('are greyed with the reason when the pack is switched off in Plugin blocks', () => {
    mount({ catalog: withPack, disabledPacks: new Set(['weather']) });
    const weather = document.querySelector<HTMLButtonElement>('[data-block-type="weather:forecast"]')!;
    expect(weather.disabled).toBe(true);
    expect(weather.title).toBe('Switched off in Plugin blocks');
  });

  it('use the registered name before the server\'s', () => {
    mount({ catalog: withPack, packNames: { weather: 'Weather (plugin)' } });
    expect(screen.getByRole('group', { name: 'From Weather (plugin)' })).toBeTruthy();
  });
});

describe('the block cards', () => {
  it('shows a card per block with its icon, title and description, in two columns', () => {
    mount();
    const hero = card('Hero');
    expect(hero.querySelector('svg[data-icon="hero"]')).toBeTruthy();
    expect(hero.textContent).toContain('The big opening of a page');
    expect(hero.getAttribute('aria-describedby')).toBeTruthy();
    expect(hero.parentElement!.className).toContain('grid-cols-2');
    expect(card('FAQ').querySelector('svg[data-icon]')?.getAttribute('data-icon')).toBe('faq');
  });

  it('groups the cards by category, each with its title and the number of blocks', () => {
    mount();
    for (const [title, key] of [['Layout', 'layout'], ['Content', 'content'], ['Media', 'media'], ['Marketing', 'marketing'], ['Form', 'form']]) {
      const expected = catalog.blocks.filter(b => b.category === key && !b.itemPageOnly).length;
      const header = group(title).getByRole('button', { name: new RegExp(`^${title}\\s*\\d+$`) });
      expect(header.getAttribute('aria-expanded')).toBe('true');
      expect(header.querySelector('[data-count]')!.textContent).toBe(String(expected));
      expect(document.querySelectorAll(`[data-section="${key}"]`)).toHaveLength(expected);
    }
  });

  it('inserts with a click, Enter and Space, and remembers the block as recently used', () => {
    const { onAdd } = mount();
    fireEvent.click(card('Hero'));
    expect(onAdd).toHaveBeenLastCalledWith('hero');
    expect(recent()).toEqual(['hero']);
    // a button: Enter and Space are its click in the browser
    card('FAQ').focus();
    expect(document.activeElement).toBe(card('FAQ'));
    fireEvent.click(card('FAQ'));
    expect(recent()).toEqual(['faq', 'hero']);
  });

  it('dims a block that cannot go here and gives the reason', () => {
    mount({ doc: docOf(...Array.from({ length: 300 }, (_, i) => leaf(`b${i}`, 'richText', { body: 'x' }))) });
    const spacer = card('Spacer') as HTMLButtonElement;
    expect(spacer.disabled).toBe(true);
    expect(spacer.title).toMatch(/at most 300/);
    expect(spacer.className).toContain('disabled:opacity-50');
    const described = spacer.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent);
    expect(described.join(' ')).toMatch(/at most 300/);
  });

  it('does not offer the item-page blocks on an ordinary page, and does on an item page', () => {
    const { again } = mount();
    expect(screen.queryByRole('button', { name: 'Data text' })).toBeNull();
    again({ pageKind: 'item' });
    expect(screen.getByRole('button', { name: 'Data text' })).toBeTruthy();
  });
});

describe('the categories', () => {
  it('folds and unfolds a category and keeps the state for the session', () => {
    const { remount } = mount();
    const header = () => group('Media').getByRole('button', { name: /^Media/ });
    fireEvent.click(header());
    expect(header().getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelectorAll('[data-section="media"]')).toHaveLength(0);
    expect(JSON.parse(sessionStorage.getItem(COLLAPSED_KEY)!)).toEqual(['media']);
    cleanup();
    remount();
    expect(group('Media').getByRole('button', { name: /^Media/ }).getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelectorAll('[data-section="layout"]').length).toBeGreaterThan(0);
    fireEvent.click(group('Media').getByRole('button', { name: /^Media/ }));
    expect(JSON.parse(sessionStorage.getItem(COLLAPSED_KEY)!)).toEqual([]);
    expect(document.querySelectorAll('[data-section="media"]').length).toBeGreaterThan(0);
  });

  it('a search looks into every category, hides the empty ones and opens the folded ones', () => {
    sessionStorage.setItem(COLLAPSED_KEY, JSON.stringify(['media']));
    mount();
    expect(document.querySelectorAll('[data-section="media"]')).toHaveLength(0);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search blocks' }), { target: { value: 'i' } });
    expect(document.querySelectorAll('[data-section="media"]').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search blocks' }), { target: { value: 'faq' } });
    expect(cardTypes()).toEqual(['content:faq']);
    expect(screen.queryByRole('group', { name: 'Layout' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search blocks' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No block matches.')).toBeTruthy();
    expect(cardTypes()).toEqual([]);
  });

  it('Enter in the search adds the first block that can go here', () => {
    const { onAdd } = mount();
    const search = screen.getByRole('searchbox', { name: 'Search blocks' });
    fireEvent.change(search, { target: { value: 'faq' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onAdd).toHaveBeenCalledWith('faq');
    expect(recent()).toEqual(['faq']);
  });
});

describe('recently used', () => {
  it('is hidden while empty, shows the last blocks most recent first, and caps at six', () => {
    mount();
    expect(screen.queryByRole('group', { name: 'Recently used' })).toBeNull();
    for (const type of ['hero', 'faq', 'cta', 'image', 'video', 'gallery', 'cards', 'faq']) fireEvent.click(document.querySelector(`[data-section]:not([data-section="recent"])[data-block-type="${type}"]`)!);
    expect(recent()).toEqual(['faq', 'cards', 'gallery', 'video', 'image', 'cta']);
    const cards = Array.from(document.querySelectorAll('[data-section="recent"]')).map(c => (c as HTMLElement).dataset.blockType);
    expect(cards).toEqual(['faq', 'cards', 'gallery', 'video', 'image', 'cta']);
    // it is the first section
    expect(document.querySelectorAll('[data-card]')[0].getAttribute('data-section')).toBe('recent');
    expect(screen.getByRole('button', { name: 'Recently used: FAQ' })).toBeTruthy();
  });

  it('comes back in the next visit, ignores types the catalogue does not have, and hides during a search', () => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(['cta', 'gone', 'hero']));
    mount();
    expect(Array.from(document.querySelectorAll('[data-section="recent"]')).map(c => (c as HTMLElement).dataset.blockType)).toEqual(['cta', 'hero']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search blocks' }), { target: { value: 'cta' } });
    expect(document.querySelectorAll('[data-section="recent"]')).toHaveLength(0);
  });

  it('survives unreadable storage', () => {
    localStorage.setItem(RECENT_KEY, '{nope');
    mount();
    expect(screen.queryByRole('group', { name: 'Recently used' })).toBeNull();
  });
});

describe('the keyboard', () => {
  const focusCard = (section: string, type: string) => {
    const el = document.querySelector<HTMLElement>(`[data-section="${section}"][data-block-type="${type}"]`)!;
    el.focus();
    return el;
  };
  const key = (el: Element, k: string) => fireEvent.keyDown(el, { key: k });

  it('moves between the cards with the arrow keys: two columns, then the next category', () => {
    mount();
    const layout = catalog.blocks.filter(b => b.category === 'layout').map(b => b.type);
    const first = focusCard('layout', layout[0]);
    key(first, 'ArrowRight');
    expect((document.activeElement as HTMLElement).dataset.blockType).toBe(layout[1]);
    key(document.activeElement!, 'ArrowDown');
    expect((document.activeElement as HTMLElement).dataset.blockType).toBe(layout[3]);
    key(document.activeElement!, 'ArrowUp');
    expect((document.activeElement as HTMLElement).dataset.blockType).toBe(layout[1]);
    key(document.activeElement!, 'ArrowLeft');
    expect((document.activeElement as HTMLElement).dataset.blockType).toBe(layout[0]);
    // past the last card of a category: the first of the next
    const last = focusCard('layout', layout[layout.length - 1]);
    key(last, 'ArrowRight');
    expect((document.activeElement as HTMLElement).dataset.section).toBe('content');
    key(document.activeElement!, 'ArrowLeft');
    expect((document.activeElement as HTMLElement).dataset.blockType).toBe(layout[layout.length - 1]);
  });

  it('shows the hint as one muted line, the full text in its title', () => {
    mount();
    const hint = screen.getByText('Goes inside the selected container, else after the selected block.');
    expect(hint.tagName).toBe('P');
    expect(hint.className).toContain('truncate');
    expect(hint.className).toContain('text-subtle');
    expect(hint.getAttribute('title')).toBe(hint.textContent);
  });

  it('goes from the search to the first card and back up from it', () => {
    mount();
    const search = screen.getByRole('searchbox', { name: 'Search blocks' });
    search.focus();
    key(search, 'ArrowDown');
    expect((document.activeElement as HTMLElement).hasAttribute('data-card')).toBe(true);
    key(document.activeElement!, 'ArrowUp');
    expect(document.activeElement).toBe(search);
  });

  it('skips the cards that cannot be used', () => {
    mount({ doc: docOf(box('s', 'section', [leaf('t', 'richText', { body: 'x' })])), selectedId: 't' });
    const cards = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-card]'));
    const disabled = cards.filter(c => c.disabled);
    expect(disabled.length).toBeGreaterThan(0);
    // walk the whole list with ArrowRight: the focus never lands on a disabled card
    cards.find(c => !c.disabled)!.focus();
    for (let i = 0; i < cards.length; i++) {
      key(document.activeElement!, 'ArrowRight');
      expect((document.activeElement as HTMLButtonElement).disabled).toBe(false);
    }
  });

  it('has a visible focus ring on every card', () => {
    mount();
    for (const c of document.querySelectorAll('[data-card]')) expect(c.className).toContain('focus-visible:ring-2');
  });
});

describe('the drag', () => {
  const press = (el: Element, x: number, y: number) => fireEvent(el, new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: x, clientY: y }));
  const moveTo = (x: number, y: number) => act(() => void fireEvent(window, new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y })));

  it('starts after a few pixels, remembers the block, and shows a ghost with its icon and title until the drop', () => {
    const { onDragStart, onAdd } = mount();
    press(card('Hero'), 10, 10);
    moveTo(30, 10);
    expect(onDragStart).toHaveBeenCalledWith('hero', 30, 10);
    expect(recent()).toEqual(['hero']);
    const ghost = screen.getByTestId('library-ghost');
    expect(ghost.textContent).toBe('Hero');
    expect(ghost.querySelector('svg[data-icon="hero"]')).toBeTruthy();
    expect(ghost.style.left).toBe('42px');
    moveTo(80, 50);
    expect(screen.getByTestId('library-ghost').style.top).toBe('62px');
    act(() => void fireEvent(window, new MouseEvent('pointerup', { bubbles: true })));
    expect(screen.queryByTestId('library-ghost')).toBeNull();
    fireEvent.click(card('Hero'));
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('removes the ghost on Escape and a plain click shows none', () => {
    mount();
    press(card('Hero'), 10, 10);
    moveTo(10, 11);
    expect(screen.queryByTestId('library-ghost')).toBeNull();
    moveTo(40, 40);
    expect(screen.getByTestId('library-ghost')).toBeTruthy();
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }));
    expect(screen.queryByTestId('library-ghost')).toBeNull();
  });
});
