import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '../extension/defineExtension';
import { pageOrSlice } from '../extension/localPage';
import type { SelectOption } from '../components/select/types';

/** The users plugin's list (`GET /api/v1/qcli/users?page=&size=&q=`). */
export const USERS_PATH = '/api/v1/qcli/users';
const SIZE = 50;

interface UserRow {
  name?: string;
  email?: string;
}

export interface UserOptionsResult {
  /** False once the server has no users list for this person (no users plugin: 404; no `users:read`: 403; or any failure): fall back to free text. */
  available: boolean;
  /** Users on their way. */
  loading: boolean;
  /** The first page of users, or the ones matching the last search: value and label are the user's name, the description the email. */
  options: SelectOption[];
  /** For a Select/MultiSelect's `onSearch` (it debounces and calls it with `''` when the list closes). */
  onSearch: (text: string) => void;
}

const toOptions = (rows: UserRow[]): SelectOption[] =>
  rows.filter(u => typeof u?.name === 'string' && u.name).map(u => ({ value: u.name as string, label: u.name as string, description: u.email || undefined }));

/**
 * The users of the server's users plugin as Select options, searched on the server (`q`, over name and email). Inside
 * an extension only. Without the plugin (or without permission to list users) `available` is false, so a page keeps its
 * text input.
 */
export function useUserOptions(): UserOptionsResult {
  const api = useApi();
  const [state, setState] = useState<{ available: boolean; loading: boolean; options: SelectOption[] }>({ available: true, loading: true, options: [] });
  const seq = useRef(0);
  const off = useRef(false);

  const load = useCallback((q: string) => {
    if (off.current) return;
    const mine = ++seq.current;
    setState(s => ({ ...s, loading: true }));
    const params = new URLSearchParams({ page: '1', size: String(SIZE) });
    if (q) params.set('q', q);
    api.get<unknown>(`${USERS_PATH}?${params}`, { quiet: true }).then(
      answer => {
        if (mine !== seq.current) return;
        const paged = !Array.isArray(answer);
        let rows = pageOrSlice<UserRow>(answer, 1, SIZE, (a: { items?: UserRow[] }) => a?.items ?? []).items;
        // A server that does not search answers its whole list: narrow it here
        if (q && !paged) rows = rows.filter(u => `${u.name ?? ''} ${u.email ?? ''}`.toLowerCase().includes(q.toLowerCase()));
        setState({ available: true, loading: false, options: toOptions(rows) });
      },
      () => {
        if (mine !== seq.current) return;
        // 404 (no users plugin), 403 (no users:read), anything else: free text
        off.current = true;
        setState({ available: false, loading: false, options: [] });
      },
    );
  }, [api]);

  useEffect(() => {
    const counter = seq;
    off.current = false;
    load('');
    return () => { counter.current++; };
  }, [load]);

  return { ...state, onSearch: load };
}
