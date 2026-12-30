import { NavLink } from 'react-router';
import AppLogo from './AppLogo';
import { useAppName } from '../hooks/useAppName';
import ConnectionStatus from './ConnectionStatus';
import LanguagePicker from './LanguagePicker';
import ThemePicker from './ThemePicker';
import AccountMenu from './AccountMenu';
import { useI18n } from '../i18n';
import { useVisibleNavItems } from '../hooks/useVisibleNavItems';
import { openCommandPalette } from './commandPaletteEvents';
import { navItemText } from './navItems';
import NavIcon from './NavIcon';
import { NavEntryText } from './NavBadge';
import NotificationBell from './NotificationBell';
import Tooltip from './Tooltip';
import { sidebarShortcutLabel, useSidebarCollapsed } from './sidebarPrefs';
import { PanelButtons } from './ExtensionPanels';

/**
 * The sidebar of wide screens (from `lg` up); smaller screens open the same navigation as a drawer (NavDrawer). It
 * collapses to a narrow rail of icons (Ctrl+B / ⌘B, the button above the account, or the command palette), remembered
 * in this browser.
 */
export default function Sidebar() {
  const { t } = useI18n();
  const appName = useAppName();
  const visibleItems = useVisibleNavItems();
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  const toggleLabel = t(collapsed ? 'nav.expandMenu' : 'nav.collapseMenu');

  return (
    <aside
      id="sidebar"
      className={`${collapsed ? 'w-14' : 'w-[220px]'} flex-shrink-0 overflow-x-hidden transition-[width] duration-200 motion-reduce:transition-none bg-sidebar border-r border-border flex flex-col h-screen sticky top-0`}
    >
      {/* Logo */}
      <div className={`shrink-0 py-5 border-b border-border ${collapsed ? 'flex flex-col items-center' : 'px-4'}`}>
        <div className="flex items-center gap-2">
          <AppLogo size={28} />
          {!collapsed && <span className="font-bold text-heading">{appName}</span>}
        </div>
        <ConnectionStatus compact={collapsed} />
      </div>

      {/* Search (Ctrl+K / ⌘K) */}
      <div className={`shrink-0 pt-3 flex items-center gap-1 ${collapsed ? 'flex-col px-1.5' : 'px-2'}`}>
        {collapsed ? (
          <button
            type="button"
            onClick={openCommandPalette}
            aria-label={t('components.paletteOpen')}
            title={`${t('components.paletteOpen')} (${shortcutLabel()})`}
            className="w-8 h-8 shrink-0 inline-flex items-center justify-center rounded-lg text-muted hover:text-text hover:bg-control transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-4-4" />
            </svg>
          </button>
        ) : (
          <button
            onClick={openCommandPalette}
            className="flex-1 min-w-0 flex items-center gap-2 px-3 py-1.5 text-xs text-subtle bg-field border border-field-border hover:bg-control-hover rounded-lg transition-colors"
          >
            <span aria-hidden>⌕</span>
            <span className="flex-1 text-left">{t('components.paletteOpen')}</span>
            <kbd className="text-[10px] font-sans border border-border rounded px-1">{shortcutLabel()}</kbd>
          </button>
        )}
        <NotificationBell />
      </div>

      {/* Side panels (the assistant) */}
      <div className="shrink-0 px-2 pt-2 empty:hidden">
        <PanelButtons />
      </div>

      {/* Nav */}
      <nav aria-label={t('nav.menu')} className={`flex-1 min-h-0 py-3 overflow-y-auto overflow-x-hidden overscroll-contain ${collapsed ? 'px-1.5' : 'px-2'}`}>
        {visibleItems.map(item => {
          const text = navItemText(item, t);
          const link = (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                `relative flex items-center rounded-lg text-sm mb-0.5 transition-colors ${
                  collapsed ? 'w-full justify-center py-2' : 'gap-2.5 px-3 py-2'
                } ${isActive ? 'bg-primary/15 text-accent' : 'text-muted hover:text-text hover:bg-control'}`
              }
            >
              <NavIcon icon={item.icon} />
              <NavEntryText path={item.path} text={text} compact={collapsed} />
            </NavLink>
          );
          return collapsed ? (
            <Tooltip key={item.path} className="w-full" content={() => text}>{() => link}</Tooltip>
          ) : link;
        })}
      </nav>

      {/* Collapse / expand */}
      <div className={`shrink-0 px-2 pb-1 flex ${collapsed ? 'justify-center' : 'justify-end'}`}>
        <button
          type="button"
          onClick={e => {
            // Safari does not focus a button on click: keep the focus on the toggle in every browser
            e.currentTarget.focus();
            setCollapsed(!collapsed);
          }}
          aria-label={toggleLabel}
          aria-expanded={!collapsed}
          aria-controls="sidebar"
          title={`${toggleLabel} (${sidebarShortcutLabel()})`}
          className="w-8 h-8 shrink-0 inline-flex items-center justify-center rounded-lg text-muted hover:text-text hover:bg-control transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={collapsed ? 'm9 6 6 6-6 6' : 'm15 6-6 6 6 6'} />
          </svg>
        </button>
      </div>

      {/* User */}
      <div className={`shrink-0 py-2 border-t border-border ${collapsed ? 'px-1.5 flex justify-center' : 'px-2'}`}>
        <AccountMenu compact={collapsed} align="start" />
      </div>
      {!collapsed && (
        <div className="shrink-0 px-4 pb-3 flex items-center gap-2">
          <div className="flex-1 min-w-0"><LanguagePicker /></div>
          <ThemePicker />
        </div>
      )}
    </aside>
  );
}

/** ⌘K on Apple devices, Ctrl+K elsewhere. */
function shortcutLabel(): string {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
}
