import { useEffect } from 'react';
import { usePageContext, useStoredState } from '@qodalis/console-kit';
import { projectPageContext } from './taskView';
import { useTasks } from './context';

/** The project a tab shows: `?project=KEY` in the URL, else the last one used by this viewer, else the first one. */
export function useSelectedProject() {
  const { projects, params, setQuery } = useTasks();
  const [stored, setStored] = useStoredState<string>('qd-tasks-project', value => value, () => '');
  const fromUrl = params.get('project') ?? '';
  const list = projects ?? [];
  const known = (key: string) => list.some(p => p.key === key);
  const key = known(fromUrl) ? fromUrl : known(stored) ? stored : (list.find(p => !p.archived) ?? list[0])?.key ?? null;
  // The choice is in the URL (a link shows the same project), unless the URL says it already
  useEffect(() => {
    if (key && fromUrl !== key && projects) setQuery({ project: key });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fromUrl, projects]);
  useEffect(() => { if (key && key !== stored) setStored(key); }, [key, stored, setStored]);
  const shown = key ? list.find(p => p.key === key) : undefined;
  usePageContext(shown && projectPageContext(shown));
  return { key, set: (next: string) => setQuery({ project: next }) };
}

