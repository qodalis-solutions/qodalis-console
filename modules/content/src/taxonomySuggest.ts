import { useEffect, useState } from 'react';
import { useApi } from '@qodalis/console-kit';
import { getAllTaxonomies, getAllTaxonomyValues, type TaxonomySummary } from './api';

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
 * The values already used under `key`, so editors reuse "MD" instead of typing variants: the first 100 come with the
 * taxonomy list, the rest are read page by page when the taxonomy has more (and cached per key).
 */
export function useTaxonomyValues(key: string, taxonomies: TaxonomySummary[]): string[] {
  const api = useApi();
  const found = taxonomies.find(t => t.key === key.trim().toLowerCase());
  const [loaded, setLoaded] = useState<Record<string, string[]>>({});
  const foundKey = found?.key;
  const needsMore = !!found && found.valueCount > found.values.length && !(found.key in loaded);
  useEffect(() => {
    if (!needsMore || !foundKey) return;
    let live = true;
    getAllTaxonomyValues(api, foundKey).then(
      all => live && setLoaded(prev => ({ ...prev, [foundKey]: all.map(v => v.value) })),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [api, needsMore, foundKey]);
  if (!found) return [];
  return loaded[found.key] ?? found.values.map(v => v.value);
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

