import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Badge, DropdownMenu, MENU_SEPARATOR, Tooltip, type DropdownMenuItem } from '@qodalis/console-kit';
import type { PageState } from '../api';
import { useI18n } from '../i18n';
import { stateTone } from '../pagesView';
import { BUTTON, LINK, PRIMARY_BUTTON } from '../ui';
import { ZOOMS, type SaveState, type Zoom } from './layoutModel';
import { DEVICES, type Device } from './model';
import { DEVICE_WIDTH } from './previewAttach';
import { barMode, useEditorWidth } from './barMode';

export interface EditorToolbarProps {
  title: string;
  /** The page's state; absent in the part editor (a part has none: `kindLabel` is shown instead). */
  state?: PageState;
  /** The part editor: the kind of the part ("Header"), shown in place of the state; there is no publish, revisions or address. */
  kindLabel?: string;
  /** The name of the settings entry of the More menu (default: the page's settings). */
  settingsLabel?: string;
  /** The name of the way back (default: back to the pages). */
  backLabel?: string;
  dirty: boolean;
  readOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  device: Device;
  /** The devices whose layer holds own style on the selected block (a dot on the device button). */
  overrides?: Record<Device, boolean>;
  /** Hidden on phones: the preview tab has the whole width there (no zoom and no full screen either). */
  showDevices: boolean;
  zoom: Zoom;
  /** The scale the page is drawn at (what "Fit" came to): the zoom button shows it for Fit. */
  scale?: number;
  settingsOn: boolean;
  canPublish: boolean;
  saving: boolean;
  publishing: boolean;
  /** Why Save is off (a text for the tooltip), or null when it is on. */
  saveOff: string | null;
  /** Saved, unsaved, saving or blocked by errors: the chip next to Save. */
  saveState: SaveState;
  fullscreen: boolean;
  /** Callback refs of the full-screen button and the exit button (the editor moves the focus between them). */
  toggleButton?: (el: HTMLButtonElement | null) => void;
  exitButton?: (el: HTMLButtonElement | null) => void;
  /** The live address of a published page. */
  viewUrl: string | null;
  /** The editor's measured width, when the editor measures it (the bar measures it itself otherwise). */
  editorWidth?: number;
  /** The Panels button, at the start of the bar: only in the narrow editor, where the left panel is a drawer. */
  panels?: { open: boolean; controls: string; onToggle: () => void };
  onBack: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onDevice: (device: Device) => void;
  onZoom: (zoom: Zoom) => void;
  onFullscreen: (on: boolean) => void;
  onSettings: () => void;
  /** Absent: the Revisions entry is not offered. */
  onRevisions?: () => void;
  /** Keeps the page as a page template of the site; absent: the entry is not offered. */
  onSaveAsTemplate?: () => void;
  onSave: () => void;
  onSaveAndPublish?: () => void;
}

const ICON = { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const DEVICE_ICON: Record<Device, ReactNode> = {
  mobile: <svg {...ICON}><rect x="7" y="2" width="10" height="20" rx="2" /><path d="M11 18h2" /></svg>,
  tablet: <svg {...ICON}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M11 17h2" /></svg>,
  desktop: <svg {...ICON}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>,
};
const EXIT_ICON = <svg {...ICON}><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg>;

const UNDO_ICON = <svg {...ICON}><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>;
const REDO_ICON = <svg {...ICON}><path d="m15 14 5-5-5-5" /><path d="M20 9H10a6 6 0 0 0 0 12h3" /></svg>;
const PANELS_ICON = <svg {...ICON}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>;
const BACK_ICON = <svg {...ICON}><path d="m15 18-6-6 6-6" /></svg>;
const MORE_ICON = <svg {...ICON} fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>;
const CARET_ICON = <svg {...ICON} width={10} height={10}><path d="m6 9 6 6 6-6" /></svg>;

const CHIP_TONE: Record<SaveState, string> = { saved: 'text-muted', unsaved: 'text-warning', saving: 'text-muted', invalid: 'text-error' };
const DOT_TONE: Record<string, string> = { success: 'bg-success', warning: 'bg-warning', error: 'bg-error', info: 'bg-info', neutral: 'bg-subtle' };

const ICON_BUTTON = 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-control text-text transition-colors enabled:hover:bg-control-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** The device widths as a radio group of icon buttons: one tab stop, the arrow keys move and choose, Home and End go to the ends. */
function DeviceSwitch({ device, onDevice, overrides, labels }: { device: Device; onDevice: (device: Device) => void; overrides?: Record<Device, boolean>; labels: boolean }) {
  const { t } = useI18n();
  const group = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = DEVICES.indexOf(device);
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? DEVICES.length - 1 : (index + step + DEVICES.length) % DEVICES.length;
    if (step === 0 && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    onDevice(DEVICES[next]);
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };
  return (
    <div ref={group} role="radiogroup" aria-label={t('site.editor.devices')} onKeyDown={onKeyDown} className="inline-flex shrink-0 overflow-hidden rounded-lg border border-border">
      {DEVICES.map(item => {
        const width = DEVICE_WIDTH[item];
        const own = !!overrides?.[item];
        const name = (width ? t('site.editor.device.width', { name: t(`site.form.device.${item}`), width: String(width) }) : t('site.editor.device.full')) + (own ? `, ${t('site.canvas.style.deviceOverrides')}` : '');
        const on = device === item;
        return (
          <Tooltip key={item} content={() => name}>
            {describedBy => (
              <button
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={name}
                aria-describedby={describedBy}
                tabIndex={on ? 0 : -1}
                onClick={() => onDevice(item)}
                className={`relative inline-flex h-8 items-center justify-center gap-1.5 px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${on ? 'bg-primary text-on-primary' : 'bg-control text-text hover:bg-control-hover'}`}
              >
                {DEVICE_ICON[item]}
                {labels && <span aria-hidden>{t(`site.form.device.${item}`)}</span>}
                {own && <span aria-hidden data-testid={`device-dot-${item}`} className={`h-1.5 w-1.5 rounded-full ${on ? 'bg-on-primary' : 'bg-primary'}`} />}
              </button>
            )}
          </Tooltip>
        );
      })}
    </div>
  );
}

/** A small button with the zoom ("100%", "Fit 63%") that opens the choices: 50, 75, 100 and Fit. */
function ZoomMenu({ zoom, scale, onZoom }: { zoom: Zoom; scale: number; onZoom: (zoom: Zoom) => void }) {
  const { t } = useI18n();
  const name = (z: Zoom) => (z === 'fit' ? t('site.canvas.zoom.fit') : `${z}%`);
  const items: DropdownMenuItem[] = ZOOMS.map(z => ({
    key: String(z),
    label: name(z),
    title: z === 'fit' ? t('site.canvas.zoom.fitHint') : undefined,
    icon: <span aria-hidden className="inline-block w-3">{zoom === z ? '✓' : ''}</span>,
    onSelect: () => onZoom(z),
  }));
  const shown = zoom === 'fit' ? t('site.canvas.topbar.zoomFit', { zoom: Math.round(scale * 100) }) : `${zoom}%`;
  return (
    <span data-testid="zoom-control" data-zoom={String(zoom)} className="inline-flex shrink-0">
      <DropdownMenu
        items={items}
        label={t('site.canvas.zoom.label')}
        buttonClassName="inline-flex h-8 w-20 items-center justify-between gap-1 rounded-lg bg-control px-2.5 text-xs tabular-nums text-text transition-colors hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span aria-hidden className="truncate">{shown}</span>
        {CARET_ICON}
      </DropdownMenu>
    </span>
  );
}

/**
 * The editor's bar, always one row: left the way back, the page's name and state and its address; in the middle the preview width and
 * zoom; right undo and redo, the save state and the save actions, and a More menu (page settings, revisions, full screen; the address
 * too when the editor is narrower than 1280 px). Narrower editors give the state as a dot. The widths are those of the editor, not the window.
 */
export default function EditorToolbar(p: EditorToolbarProps) {
  const { t } = useI18n();
  const { toggleButton, exitButton } = p;
  const root = useRef<HTMLDivElement>(null);
  const moreHost = useRef<HTMLSpanElement>(null);
  const measured = useEditorWidth(root, 'parent', p.editorWidth === undefined);
  const mode = barMode(p.editorWidth ?? measured);
  const chip: Record<SaveState, string> = {
    saved: t('site.canvas.save.saved'),
    unsaved: t('site.editor.unsaved'),
    saving: t('site.editor.saving'),
    invalid: t('site.canvas.save.invalid'),
  };
  // The More button takes the focus back after full screen ends (the editor finds it through this ref)
  useEffect(() => {
    toggleButton?.(moreHost.current?.querySelector('button') ?? null);
    return () => toggleButton?.(null);
  }, [toggleButton]);

  const stateText = p.kindLabel ?? t(`site.pages.state.${p.state ?? 'draft'}`);
  const tone = p.kindLabel ? 'neutral' : stateTone(p.state ?? 'draft');
  const phone = !p.showDevices;
  const more: Array<DropdownMenuItem | typeof MENU_SEPARATOR> = [
    { key: 'settings', label: p.settingsLabel ?? t('site.editor.pageSettings'), icon: <span aria-hidden className="inline-block w-3">{p.settingsOn ? '✓' : ''}</span>, onSelect: p.onSettings },
  ];
  if (p.onSaveAsTemplate) more.push({ key: 'template', label: t('site.library.template.save'), icon: <span aria-hidden className="inline-block w-3" />, onSelect: p.onSaveAsTemplate });
  if (p.onRevisions) more.push({ key: 'revisions', label: t('site.editor.revisions'), icon: <span aria-hidden className="inline-block w-3" />, onSelect: p.onRevisions });
  if (p.showDevices && !p.fullscreen) {
    more.push({ key: 'fullscreen', label: t('site.canvas.fullscreen.enter'), title: t('site.canvas.fullscreen.hint'), icon: <span aria-hidden className="inline-block w-3" />, onSelect: () => p.onFullscreen(true) });
  }
  const viewUrl = p.viewUrl;
  if (viewUrl && !mode.wide) {
    more.push(MENU_SEPARATOR, { key: 'view', label: t('site.editor.view'), icon: <span aria-hidden className="inline-block w-3" />, onSelect: () => void window.open(viewUrl, '_blank', 'noopener,noreferrer') });
  }

  return (
    <div ref={root} data-testid="editor-bar" data-wide={mode.wide} data-tiny={mode.tiny} className={`flex items-center gap-2 ${phone ? 'flex-wrap' : 'flex-nowrap'}`}>
      <div className={`flex min-w-0 items-center gap-2 ${phone ? 'basis-full' : 'flex-1'}`}>
        {p.panels && (
          <Tooltip content={() => t('site.canvas.panels')}>
            {describedBy => (
              <button
                type="button"
                data-panels-toggle
                className={ICON_BUTTON}
                aria-label={t('site.canvas.panels')}
                aria-describedby={describedBy}
                aria-expanded={p.panels!.open}
                aria-controls={p.panels!.controls}
                onClick={p.panels!.onToggle}
              >
                {PANELS_ICON}
              </button>
            )}
          </Tooltip>
        )}
        {mode.tiny ? (
          <Tooltip content={() => (p.backLabel ?? t('site.editor.back'))}>
            {describedBy => <button type="button" className={ICON_BUTTON} aria-label={(p.backLabel ?? t('site.editor.back'))} aria-describedby={describedBy} onClick={p.onBack}>{BACK_ICON}</button>}
          </Tooltip>
        ) : (
          <button type="button" className={`${BUTTON} shrink-0 whitespace-nowrap`} onClick={p.onBack}>{(p.backLabel ?? t('site.editor.back'))}</button>
        )}
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-medium text-heading">
          <span className="truncate">{p.title || t('site.editor.untitled')}</span>
          {mode.tiny ? (
            <span role="img" data-testid="state-dot" aria-label={t('site.canvas.topbar.stateDot', { state: stateText })} title={stateText} className={`h-2 w-2 shrink-0 rounded-full ${DOT_TONE[tone] ?? 'bg-subtle'}`} />
          ) : (
            <span className="shrink-0 whitespace-nowrap"><Badge variant={tone}>{stateText}</Badge></span>
          )}
        </h2>
        {viewUrl && mode.wide && <a href={viewUrl} target="_blank" rel="noopener noreferrer" className={`${LINK} shrink-0 whitespace-nowrap text-xs`}>{t('site.editor.view')}</a>}
      </div>

      {p.showDevices && (
        <div className="flex shrink-0 items-center gap-2">
          <DeviceSwitch device={p.device} onDevice={p.onDevice} overrides={p.overrides} labels={mode.labels} />
          <ZoomMenu zoom={p.zoom} scale={p.scale ?? 1} onZoom={p.onZoom} />
        </div>
      )}

      <div className={`flex shrink-0 items-center gap-2 ${phone ? 'ml-auto' : ''}`}>
        {!p.readOnly && (
          <>
            <Tooltip content={() => t('site.editor.undoHint')}>
              {describedBy => <button type="button" className={ICON_BUTTON} aria-label={t('site.editor.undo')} aria-describedby={describedBy} disabled={!p.canUndo} onClick={p.onUndo}>{UNDO_ICON}</button>}
            </Tooltip>
            <Tooltip content={() => t('site.editor.redoHint')}>
              {describedBy => <button type="button" className={ICON_BUTTON} aria-label={t('site.editor.redo')} aria-describedby={describedBy} disabled={!p.canRedo} onClick={p.onRedo}>{REDO_ICON}</button>}
            </Tooltip>
            <span role="status" aria-label={t('site.canvas.save.label')} data-state={p.saveState} title={p.saveState === 'invalid' ? (p.saveOff ?? undefined) : undefined} className={`shrink-0 whitespace-nowrap text-xs ${CHIP_TONE[p.saveState]}`}>
              {chip[p.saveState]}
            </span>
            <button type="button" className={`${BUTTON} whitespace-nowrap`} disabled={!!p.saveOff || p.saving || p.publishing} title={p.saveOff ?? t('site.editor.saveHint')} aria-keyshortcuts="Control+S Meta+S" onClick={p.onSave}>
              {p.saving ? t('site.editor.saving') : t('site.editor.save')}
            </button>
            {p.canPublish && p.onSaveAndPublish && (
              <button type="button" className={`${PRIMARY_BUTTON} whitespace-nowrap`} disabled={(!!p.saveOff && p.dirty) || p.saving || p.publishing} title={p.dirty && p.saveOff ? p.saveOff : undefined} onClick={p.onSaveAndPublish}>
                {p.publishing ? t('site.editor.publishing') : t('site.editor.saveAndPublish')}
              </button>
            )}
          </>
        )}
        {p.fullscreen && p.showDevices && (
          <button ref={exitButton} type="button" className={`${BUTTON} inline-flex items-center gap-1.5 whitespace-nowrap`} title={t('site.canvas.fullscreen.exitHint')} aria-keyshortcuts="Escape" onClick={() => p.onFullscreen(false)}>
            {EXIT_ICON}{t('site.canvas.fullscreen.exit')}
          </button>
        )}
        <span ref={moreHost} className="inline-flex shrink-0">
          <DropdownMenu items={more} label={t('site.canvas.topbar.more')} align="end" buttonClassName={ICON_BUTTON}>{MORE_ICON}</DropdownMenu>
        </span>
      </div>
    </div>
  );
}
