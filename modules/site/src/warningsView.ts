import type { NavId } from './siteNav';

/** The plain-words sentences of build warnings (keys of `overview.warn.*`) and the actions that fix them (keys of `overview.warn.action.*`). */
export type WarningKey =
  | 'noBaseUrl' | 'badBaseUrl' | 'brokenLink' | 'menuMissing' | 'partInvalid' | 'pageInvalid' | 'pageNoAddress' | 'pageBadAddress' | 'pageTwice' | 'pageItemHome'
  | 'pageItemCollection' | 'partSkipped' | 'mediaMissing' | 'tooDeep' | 'sectionNested' | 'heroImage' | 'videoHost' | 'tableLarge' | 'sharedPart' | 'sharedInChrome'
  | 'formRepeated' | 'formMissing' | 'formAction' | 'formField' | 'dataField' | 'dataCollection' | 'dataLayout' | 'dataItemPage' | 'itemOnly' | 'blockUnknown' | 'pageTooLarge';
export type WarningAction = 'setAddress' | 'openPages' | 'openMenus' | 'openMedia' | 'openForms' | 'openData' | 'openShared';

/** A build warning the Overview can say in plain words: the message (`overview.warn.<key>`, with `page` when the warning names one) and the section that fixes it, if one does. */
export interface KnownWarning {
  key: `site.overview.warn.${WarningKey}`;
  params: { page: string };
  action?: { label: `site.overview.warn.${WarningAction}`; target: NavId };
}

const ACTIONS: Record<WarningAction, NavId> = { setAddress: 'address', openPages: 'pages', openMenus: 'menus', openMedia: 'media', openForms: 'forms', openData: 'data', openShared: 'shared' };

/** The rules, most specific first: a pattern on the text of the warning (the engine's texts are plain English lines), its sentence and its action. */
const RULES: Array<[RegExp, WarningKey, WarningAction?]> = [
  [/^The site has no baseUrl\b/, 'noBaseUrl', 'setAddress'],
  [/^The site's baseUrl is not an absolute http\(s\) address/, 'badBaseUrl', 'setAddress'],
  [/is an item page of a collection that is not in the site or has no key field/, 'pageItemCollection', 'openData'],
  [/\bnot in the site\b/, 'brokenLink', 'openPages'],
  [/^Menu \S+ is not in the bundle/, 'menuMissing', 'openMenus'],
  [/^Part \S+: /, 'partInvalid', 'openShared'],
  [/^A part without an id|^The part \S+ is listed twice/, 'partSkipped', 'openShared'],
  [/^A page without an id and a path is skipped/, 'pageNoAddress'],
  [/has a path the site cannot serve and is skipped/, 'pageBadAddress', 'openPages'],
  [/appears twice; the later one is skipped/, 'pageTwice', 'openPages'],
  [/is an item page and cannot be the home page/, 'pageItemHome', 'openPages'],
  [/page_too_large:/, 'pageTooLarge', 'openPages'],
  [/^Page \S+: \S*: \w+: /, 'pageInvalid', 'openPages'],
  [/\bmedia \S+ is missing or is not an image/, 'mediaMissing', 'openMedia'],
  [/blocks are nested too deep/, 'tooDeep'],
  [/a section cannot be nested in another block/, 'sectionNested'],
  [/the hero image is only shown in/, 'heroImage'],
  [/only YouTube and Vimeo videos can be embedded/, 'videoHost'],
  [/the table has more than \d+ rows or \d+ columns/, 'tableLarge'],
  [/a shared block cannot be placed in a header, a footer or a shared part/, 'sharedInChrome', 'openShared'],
  [/is not a shared part of the site/, 'sharedPart', 'openShared'],
  [/repeated_form_part:/, 'formRepeated', 'openShared'],
  [/\bform \S+ is not in the bundle/, 'formMissing', 'openForms'],
  [/\bform \S+ has an action that is not a root-relative path/, 'formAction', 'openForms'],
  [/a field of form \S+ is skipped/, 'formField', 'openForms'],
  [/the field ".*" is not a usable field of the collection/, 'dataField', 'openData'],
  [/the collection \S+ is not one of the site's data/, 'dataCollection', 'openData'],
  [/a table needs at least one column|a list needs a title field/, 'dataLayout', 'openData'],
  [/the item page is missing or is not an item page of this collection/, 'dataItemPage', 'openData'],
  [/this block only works on an item page/, 'itemOnly', 'openPages'],
  [/unknown block type|a block is not an object with an id and a type/, 'blockUnknown'],
];

/** What a warning text of the site engine means, or null for one that stays as it is (an unknown text is shown as the engine wrote it). */
export function knownWarning(text: string): KnownWarning | null {
  for (const [pattern, key, action] of RULES) {
    if (!pattern.test(text)) continue;
    const page = /^Page (\S+?)(?:,| has | appears | is an item|:)/.exec(text)?.[1] ?? '';
    return { key: `site.overview.warn.${key}`, params: { page }, ...(action ? { action: { label: `site.overview.warn.${action}`, target: ACTIONS[action] } } : {}) };
  }
  return null;
}

/** Every key a known warning can use: the sentences and the action labels (the messages test reads this list). */
export const WARNING_KEYS: WarningKey[] = RULES.map(r => r[1]).filter((k, i, all) => all.indexOf(k) === i);
