// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { KitProvider } from '../i18n/text';
import { TimeZoneSelect } from './TimeZoneSelect';
import { formatUtcOffset, timeZoneKeywords, utcOffsetMinutes } from './timeZones';

afterEach(cleanup);

function Host({ initial = null, onValue }: { initial?: string | null; onValue?: (v: string) => void }) {
  const [value, setValue] = useState<string | null>(initial);
  return <TimeZoneSelect label="Time zone" value={value} onChange={v => { setValue(v || null); onValue?.(v); }} />;
}

const trigger = () => document.querySelector<HTMLElement>('button[role="combobox"]') as HTMLElement;
const open = async () => {
  await act(async () => { fireEvent.click(trigger()); });
};
const search = (text: string) => fireEvent.change(screen.getByPlaceholderText('Search…'), { target: { value: text } });
const names = () => screen.queryAllByRole('option').map(o => o.textContent ?? '');

describe('time zone helpers', () => {
  it('formats offsets', () => {
    expect(formatUtcOffset(0)).toBe('UTC');
    expect(formatUtcOffset(120)).toBe('UTC+2');
    expect(formatUtcOffset(-210)).toBe('UTC-3:30');
    expect(formatUtcOffset(345)).toBe('UTC+5:45');
  });
  it('computes the offset in a winter and a summer', () => {
    expect(utcOffsetMinutes('Europe/Bucharest', new Date('2026-01-15T12:00:00Z'))).toBe(120);
    expect(utcOffsetMinutes('Europe/Bucharest', new Date('2026-07-15T12:00:00Z'))).toBe(180);
    expect(utcOffsetMinutes('Asia/Kolkata', new Date('2026-01-15T12:00:00Z'))).toBe(330);
    expect(utcOffsetMinutes('Not/AZone')).toBeNull();
  });
  it('keywords hold the spaced name and the city', () => {
    expect(timeZoneKeywords('America/New_York')).toBe('America/New York New York');
  });
});

describe('TimeZoneSelect', () => {
  it('shows UTC (default) when empty', () => {
    render(<KitProvider locale="en"><Host /></KitProvider>);
    expect(trigger().textContent).toContain('UTC (default)');
  });

  it('lists zones with their offset and filters by name, city and spaces', async () => {
    render(<KitProvider locale="en"><Host /></KitProvider>);
    await open();
    search('bucharest');
    expect(names().some(n => /^Europe\/Bucharest \(UTC\+[23]\)$/.test(n))).toBe(true);
    search('NEW YORK');
    expect(names().some(n => n.startsWith('America/New_York (UTC-'))).toBe(true);
    search('new_york');
    expect(names().some(n => n.startsWith('America/New_York'))).toBe(true);
    search('zzzz');
    expect(names()).toEqual([]);
  });

  it('picks a zone as its IANA name and clears to empty', async () => {
    const seen: string[] = [];
    render(<KitProvider locale="en"><Host onValue={v => seen.push(v)} /></KitProvider>);
    await open();
    search('tokyo');
    await act(async () => { fireEvent.click(screen.getAllByRole('option')[0]); });
    expect(seen).toEqual(['Asia/Tokyo']);
    expect(trigger().textContent).toMatch(/Asia\/Tokyo \(UTC\+9\)/);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /clear/i })); });
    expect(seen).toEqual(['Asia/Tokyo', '']);
  });

  it('keeps a value the list lacks, as it is', async () => {
    render(<KitProvider locale="en"><Host initial="Asia/Calcutta_Old" /></KitProvider>);
    expect(trigger().textContent).toContain('Asia/Calcutta_Old');
  });

  it('works from the keyboard: type, arrow down, Enter', async () => {
    const seen: string[] = [];
    render(<KitProvider locale="en"><Host onValue={v => seen.push(v)} /></KitProvider>);
    await open();
    search('europe/berlin');
    const box = screen.getByPlaceholderText('Search…');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(seen).toEqual(['Europe/Berlin']);
  });
});
