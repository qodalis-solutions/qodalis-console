import { createContext, useContext } from 'react';

/** Where a link field sits (the page and the block it belongs to): what "Do something" needs to attach an action to the right button. Absent for links outside the builder (menus). */
export interface ActionTargetInfo {
  pageId: string;
  blockId: string;
  /** The block's settings: the label of the button a link belongs to names its action. */
  settings: Readonly<Record<string, unknown>>;
}
export const ActionTargetContext = createContext<ActionTargetInfo | null>(null);
export const useActionTarget = () => useContext(ActionTargetContext);
