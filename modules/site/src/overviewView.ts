import type { Site } from './api';
import type { NavId } from './siteNav';

export type StepId = 'home' | 'logo' | 'description' | 'address' | 'publish';

export interface NextStep {
  id: StepId;
  done: boolean;
}

/** The checklist of the Overview, computed from the site: `homeBlocks` is the number of blocks of the home page (`null` while it is not known: its step is left out). */
export function nextSteps(site: Pick<Site, 'logoMediaId' | 'faviconMediaId' | 'description' | 'pathPrefix' | 'hosts' | 'baseUrl' | 'activeVersionId'>, homeBlocks: number | null): NextStep[] {
  const live = site.activeVersionId !== null;
  const steps: NextStep[] = [];
  if (homeBlocks !== null) steps.push({ id: 'home', done: homeBlocks > 0 });
  steps.push({ id: 'logo', done: !!site.logoMediaId && !!site.faviconMediaId });
  steps.push({ id: 'description', done: site.description.trim() !== '' });
  // A published site has an address that works: the step is for the one nobody chose yet
  steps.push({ id: 'address', done: live || site.pathPrefix !== '' || site.hosts.length > 0 || site.baseUrl !== '' });
  steps.push({ id: 'publish', done: live });
  return steps;
}

/** The steps are shown while one is open. */
export const stepsOpen = (steps: NextStep[]): boolean => steps.some(s => !s.done);

/** Where a step is done: a section of the site, or the editor of the home page. */
export const stepTarget = (id: StepId): NavId | 'editor' => (id === 'home' ? 'editor' : id === 'logo' || id === 'description' ? 'general' : id === 'address' ? 'address' : 'overview');
