import { useVisibleNavItems } from '../hooks/useVisibleNavItems';

/** Whether the user may use the terminal: the same condition that lists the Terminal page in the menu. */
export function useCanUseCliPanel(): boolean {
  return useVisibleNavItems().some(item => item.path === '/terminal');
}

/** Whether the CLI panel is mounted: allowed, and not on the Terminal page (which has its own terminal). */
export function useShowCliPanel(pathname: string): boolean {
  const allowed = useCanUseCliPanel();
  return allowed && pathname !== '/terminal';
}
