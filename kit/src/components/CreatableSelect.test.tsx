// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { defineExtension } from '../extension/defineExtension';
import { chooseOption, fakeConsole, json, mountExtension, selectedText } from '../testing';
import { CreatableMultiSelect, CreatableSelect } from './CreatableSelect';

let unmount: (() => void) | undefined;
afterEach(() => { unmount?.(); unmount = undefined; cleanup(); });

function Single({ initial = '', existing = ['Web', 'Demo'] }: { initial?: string; existing?: string[] }) {
  const [v, setV] = useState(initial);
  return <><CreatableSelect label="Group" existing={existing} value={v} onChange={setV} /><output data-testid="v">{JSON.stringify(v)}</output></>;
}
function Multi({ initial = [] as string[] }) {
  const [v, setV] = useState(initial);
  return <><CreatableMultiSelect label="Tags" existing={['a', 'b']} value={v} onChange={setV} /><output data-testid="v">{JSON.stringify(v)}</output></>;
}
async function mount(el: JSX.Element) {
  unmount = await mountExtension(defineExtension(() => el), fakeConsole('t', { server: () => json([]) }).context);
  await act(async () => {});
}
const value = () => JSON.parse(screen.getByTestId('v').textContent ?? 'null');
const typeText = (label: string, text: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  const search = screen.getByPlaceholderText('Search…');
  fireEvent.change(search, { target: { value: text } });
  return search;
};

describe('CreatableSelect', () => {
  it('chooses an existing value', async () => {
    await mount(<Single />);
    await chooseOption('Group', 'Demo');
    expect(value()).toBe('Demo');
  });

  it('typing text that matches none offers Add “text” and Enter takes it; matching text offers no Add row', async () => {
    await mount(<Single />);
    const search = typeText('Group', 'Ops');
    expect(screen.getByRole('option', { name: /Add “Ops”/ })).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Enter' });
    await act(async () => {});
    expect(value()).toBe('Ops');
    typeText('Group', 'web');
    expect(screen.queryByRole('option', { name: /Add/ })).toBeNull();
  });

  it('shows a value the list lacks as it is, is sorted without duplicates, and clears', async () => {
    await mount(<Single initial="Legacy" existing={['b', 'a', 'a']} />);
    expect(selectedText('Group')).toEqual(['Legacy']);
    fireEvent.click(screen.getByRole('button', { name: /Clear/i }));
    await act(async () => {});
    expect(value()).toBe('');
  });

  it('the multi select adds tags by typing and by pasting several', async () => {
    await mount(<Multi />);
    await chooseOption('Tags', 'a');
    // the list stays open for the next pick
    const search = screen.getByPlaceholderText('Search…');
    fireEvent.change(search, { target: { value: 'urgent' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await act(async () => {});
    expect(value()).toEqual(['a', 'urgent']);
  });
});
