import { useEffect, useState } from 'react';
import { useApi } from '@qodalis/console-kit';
import { getAllTaxonomies, getAllTaxonomyValues, getTaxonomyValues, type TaxonomySummary } from './api';

/** The existing taxonomies (key, value count, first values), loaded once per editor; a failure (no `content:read`) means no suggestions. */
export function useTaxonomies(): TaxonomySummary[] {
  const api = useApi();
  const [list, setList] = useState<TaxonomySummary[]>([]);
  useEffect(() => {
    let live = true;
    getAllTaxonomies(api).then(all => live && setList(all), () => undefined);
    return () => {
      live = false;
    };
  }, [api]);
  return list;
}

/**
 * The values already used under `key`, so editors reuse "MD" instead of typing variants. The first 100 come with the
 * taxonomy list. A taxonomy with more asks the server for the values matching what is typed (`q`, 250 ms after the last
 * key); a server that does not filter yet answers every value (`total` is the whole count), so then all the pages are
 * read once and the browser filters, as before.
 */
export function useTaxonomyValues(key: string, taxonomies: TaxonomySummary[], typing = ''): string[] {
  const api = useApi();
  const found = taxonomies.find(t => t.key === key.trim().toLowerCase());
  const foundKey = found?.key;
  const big = !!found && found.valueCount > found.values.length;
  const total = found?.valueCount ?? 0;
  const [everything, setEverything] = useState<Record<string, string[]>>({});
  const [ignoresQuery, setIgnoresQuery] = useState<Record<string, boolean>>({});
  const [matches, setMatches] = useState<Record<string, string[]>>({});
  const [settled, setSettled] = useState('');
  const text = typing.trim();

  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 250);
    return () => clearTimeout(timer);
  }, [text]);

  // A server that filters: the values matching the typed text, 20 of them
  useEffect(() => {
    if (!big || !foundKey || !settled || ignoresQuery[foundKey] || `${foundKey}\n${settled}` in matches) return;
    let live = true;
    getTaxonomyValues(api, foundKey, { page: 1, size: 20, q: settled }).then(
      answer => {
        if (!live) return;
        if (answer.total >= total) setIgnoresQuery(prev => ({ ...prev, [foundKey]: true }));
        else setMatches(prev => ({ ...prev, [`${foundKey}\n${settled}`]: answer.items.map(v => v.value) }));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [api, big, foundKey, settled, total, ignoresQuery, matches]);

  // A server that does not: every page once
  const needsAll = !!foundKey && big && !!ignoresQuery[foundKey] && !(foundKey in everything);
  useEffect(() => {
    if (!needsAll || !foundKey) return;
    let live = true;
    getAllTaxonomyValues(api, foundKey).then(
      all => live && setEverything(prev => ({ ...prev, [foundKey]: all.map(v => v.value) })),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [api, needsAll, foundKey]);

  if (!found) return [];
  if (everything[found.key]) return everything[found.key];
  return (settled && matches[`${found.key}\n${settled}`]) || found.values.map(v => v.value);
}

/** The values to offer for the token being typed (after the last comma): not chosen yet, containing it, prefix matches first. */
export function suggestValues(all: string[], text: string, limit = 8): string[] {
  const tokens = text.split(',');
  const typing = (tokens[tokens.length - 1] ?? '').trim().toLowerCase();
  const chosen = new Set(tokens.slice(0, -1).map(v => v.trim().toLowerCase()));
  const open = all.filter(v => !chosen.has(v.toLowerCase()) && v.toLowerCase().includes(typing));
  return [...open.filter(v => v.toLowerCase().startsWith(typing)), ...open.filter(v => !v.toLowerCase().startsWith(typing))].slice(0, limit);
}

/** `text` with its last token replaced by `value`, followed by a comma for the next one. */
export function pickValue(text: string, value: string): string {
  const tokens = text.split(',');
  tokens[tokens.length - 1] = ` ${value}`;
  return `${tokens.map(t => t.trim()).filter(Boolean).join(', ')}, `;
}

