import { Tabs } from '@qodalis/console-kit';
import { useI18n } from './i18n';
import { MAX_TABS, canOpen, isDirty, type TabsState } from './state/tabs';

/** The DOM id prefix of the query tabs (a panel names its tab with `aria-labelledby={tabId(TAB_PREFIX, id)}`). */
export const TAB_PREFIX = 'de-query';

export interface TabStripProps {
  state: TabsState;
  onActivate: (id: string) => void;
  /** A new query tab for the active tab's source. */
  onAdd: () => void;
  onRename: (id: string, title: string) => void;
  /** A tab's close button, middle click or Delete: the page asks first when the tab's text changed (the same path as Alt+W). */
  onClose: (id: string) => void;
  /** The title a tab shows when it is not the one it keeps (a diagram or access tab words its own from what it shows). */
  titleOf?: (tab: TabsState['tabs'][number]) => string;
  /** The shortcut sheet button. */
  onHelp: () => void;
}

/** The query tabs: rename (double click, F2), close (button, middle click, Delete), a New tab button that stops at 20 and the shortcut sheet button. */
export default function TabStrip({ state, onActivate, onAdd, onRename, onClose, onHelp, titleOf }: TabStripProps) {
  const { t } = useI18n();
  const open = canOpen(state);
  const addLabel = t('dataExplorer.newTab');

  return (
    <div className="flex items-stretch border-b border-border">
      <div className="min-w-0 flex-1">
        <Tabs
          idPrefix={TAB_PREFIX}
          label={t('dataExplorer.tabsLabel')}
          tabs={state.tabs.map(tab => ({ id: tab.id, label: titleOf ? titleOf(tab) : tab.title, closable: true, dirty: isDirty(tab) }))}
          active={state.active}
          onChange={onActivate}
          onRename={onRename}
          onClose={onClose}
        />
      </div>
      {/* The kit's strip cannot disable its own add button, so the limit is handled by this one */}
      <button
        type="button"
        onClick={onAdd}
        disabled={!open}
        aria-label={addLabel}
        title={open ? addLabel : t('dataExplorer.tabLimit', { max: MAX_TABS })}
        className="shrink-0 self-center mx-1 w-7 h-7 inline-flex items-center justify-center rounded text-muted enabled:hover:text-text enabled:hover:bg-control-hover disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <svg aria-hidden width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <path d="M6 1.5v9M1.5 6h9" />
        </svg>
      </button>
      <button
        type="button"
        onClick={onHelp}
        aria-label={t('saved.shortcutsOpen')}
        title={t('saved.shortcutsOpen')}
        className="shrink-0 self-center mr-1 w-7 h-7 inline-flex items-center justify-center rounded text-muted hover:text-text hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
          <rect x="1.5" y="3.5" width="13" height="9" rx="1.5" />
          <path d="M4 6.5h.01M6.5 6.5h.01M9 6.5h.01M11.5 6.5h.01M4.5 9.5h7" />
        </svg>
      </button>
    </div>
  );
}
