import type { ExtensionApi } from '@qodalis/console-kit';
import { createMenu, createPage, createPart, createSite, getPage, updatePage, updateSite, type Site, type SiteCreate } from './api';
import { menuItems, starterPlan, type StarterId } from './starters';

/** The site was created but a step of the starter failed: what was done before it, and the step that failed (the site is usable as it is). */
export class StarterError extends Error {
  constructor(readonly site: Site, readonly done: string[], readonly failedStep: string, readonly reason: unknown) {
    super(`the starter stopped at "${failedStep}"`);
    this.name = 'StarterError';
  }
}

/** The steps a starter takes after the site exists, as keys the dialog can name. */
export type StarterStep = 'home' | 'pages' | 'menu' | 'header' | 'footer' | 'chrome';

/**
 * Creates a site and fills it from a starter: the home page's blocks, the other pages, the main menu and the default header and footer parts.
 * The site itself is created first: when a later step fails, a `StarterError` carries the site and what was done, so the person can open it and carry on.
 * A step that fails after others worked does not undo them.
 */
export async function createFromStarter(api: ExtensionApi, input: SiteCreate, starter: StarterId, onStep?: (step: StarterStep) => void): Promise<Site> {
  const site = await createSite(api, input);
  const plan = starterPlan(starter, site.name);
  const done: string[] = [];
  let step: StarterStep = 'home';
  try {
    if (plan.home.blocks.length > 0) {
      onStep?.('home');
      const home = await getPage(api, site.homePageId);
      await updatePage(api, home.id, { document: plan.home, revision: home.revision });
      done.push('home');
    }
    step = 'pages';
    onStep?.('pages');
    const ids: Record<string, string> = {};
    for (const page of plan.pages) {
      const created = await createPage(api, site.id, { title: page.title, slug: page.slug, document: page.document });
      ids[page.key] = created.id;
      done.push(`page:${page.slug}`);
    }
    let menuId: string | null = null;
    if (plan.menu) {
      step = 'menu';
      onStep?.('menu');
      menuId = (await createMenu(api, site.id, { name: 'Main menu', items: menuItems(plan, site.homePageId, ids, starter) })).id;
      done.push('menu');
    }
    const chrome: { header?: string; footer?: string } = {};
    if (plan.header) {
      step = 'header';
      onStep?.('header');
      chrome.header = (await createPart(api, site.id, { kind: 'header', name: 'Header', document: plan.header(menuId) })).id;
      done.push('header');
    }
    if (plan.footer) {
      step = 'footer';
      onStep?.('footer');
      chrome.footer = (await createPart(api, site.id, { kind: 'footer', name: 'Footer', document: plan.footer(menuId) })).id;
      done.push('footer');
    }
    if (chrome.header || chrome.footer) {
      step = 'chrome';
      onStep?.('chrome');
      return await updateSite(api, site.id, chrome);
    }
    return site;
  } catch (err) {
    throw new StarterError(site, done, step, err);
  }
}
