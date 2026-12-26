import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi, type SelectOption } from '@qodalis/console-kit';
import { listPeople } from './api';
import type { Person } from './types';

/** People of a project as options, searched on the server; the people already chosen stay in the list with their names. */
export function usePeopleOptions(project: string, chosen: readonly Person[]) {
  const api = useApi();
  const [found, setFound] = useState<Person[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const search = useCallback((q: string) => {
    const mine = ++seq.current;
    if (!project) return;
    setLoading(true);
    listPeople(api, project, q, 30).then(
      page => mine === seq.current && (setFound(page.items), setLoading(false)),
      () => mine === seq.current && (setFound([]), setLoading(false)),
    );
  }, [api, project]);
  useEffect(() => {
    if (!project) return;
    let live = true;
    listPeople(api, project, '', 30).then(page => live && setFound(page.items), () => undefined);
    return () => { live = false; };
  }, [api, project]);
  const byId = new Map<string, Person>();
  for (const p of [...chosen, ...found]) byId.set(p.id, p);
  const options: SelectOption[] = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name)).map(p => ({ value: p.id, label: p.name }));
  return { options, loading, onSearch: search, byId };
}

