import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Badge } from '@qodalis/console-kit';
import type { PageState } from '../api';
import { useI18n } from '../i18n';
import { stateTone } from '../pagesView';
import { BUTTON, INPUT, LINK, PRIMARY_BUTTON } from '../ui';
import { ZOOMS, isZoom, type SaveState, type Zoom } from './layoutModel';
import { DEVICES, type Device } from './model';
import { DEVICE_WIDTH } from './previewAttach';

export interface EditorToolbarProps {
  title: string;
  state: PageState;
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
  onBack: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onDevice: (device: Device) => void;
  onZoom: (zoom: Zoom) => void;
  onFullscreen: (on: boolean) => void;
  onSettings: () => void;
  onRevisions: () => void;
  onSave: () => void;
  onSaveAndPublish: () => void;
}

const ICON = { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const DEVICE_ICON: Record<Device, ReactNode> = {
  mobile: <svg {...ICON}><rect x="7" y="2" width="10" height="20" rx="2" /><path d="M11 18h2" /></svg>,
  tablet: <svg {...ICON}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M11 17h2" /></svg>,
  desktop: <svg {...ICON}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>,
};
const FULLSCREEN_ICON = <svg {...ICON}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>;
const EXIT_ICON = <svg {...ICON}><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg>;

const CHIP_TONE: Record<SaveState, string> = { saved: 'text-muted', unsaved: 'text-warning', saving: 'text-muted', invalid: 'text-error' };

/** The device widths as a radio group: one tab stop, the arrow keys move and choose, Home and End go to the ends. */
function DeviceSwitch({ device, onDevice, overrides }: { device: Device; onDevice: (device: Device) => void; overrides?: Record<Device, boolean> }) {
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
    <div ref={group} role="radiogroup" aria-label={t('site.editor.devices')} onKeyDown={onKeyDown} className="inline-flex overflow-hidden rounded-lg border border-border">
      {DEVICES.map(item => {
        const width = DEVICE_WIDTH[item];
        const own = !!overrides?.[item];
        const name = (width ? t('site.editor.device.width', { name: t(`site.form.device.${item}`), width }) : t('site.editor.device.full')) + (own ? `, ${t('site.canvas.style.deviceOverrides')}` : '');
        const on = device === item;
        return (
          <button
            key={item}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={name}
            title={name}
            tabIndex={on ? 0 : -1}
            onClick={() => onDevice(item)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${on ? 'bg-primary text-on-primary' : 'bg-control text-text hover:bg-control-hover'}`}
          >
            {DEVICE_ICON[item]}
            <span aria-hidden className="hidden xl:inline">{t(`site.form.device.${item}`)}</span>
            <span aria-hidden className="tabular-nums opacity-80">{width ?? '100%'}</span>
            {own && <span aria-hidden data-testid={`device-dot-${item}`} className={`h-1.5 w-1.5 rounded-full ${on ? 'bg-on-primary' : 'bg-primary'}`} />}
          </button>
        );
      })}
    </div>
  );
}

/** The editor's bar: back, the page's name and state, undo and redo, the device widths and zoom, full screen, page settings, revisions, the save state and the save actions. */
export default function EditorToolbar(p: EditorToolbarProps) {
  const { t } = useI18n();
  const { toggleButton, exitButton } = p;
  const zoomLabel = (zoom: Zoom) => (zoom === 'fit' ? t('site.canvas.zoom.fit') : `${zoom}%`);
  const chip: Record<SaveState, string> = {
    saved: t('site.canvas.save.saved'),
    unsaved: t('site.editor.unsaved'),
    saving: t('site.editor.saving'),
    invalid: t('site.canvas.save.invalid'),
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} onClick={p.onBack}>{t('site.editor.back')}</button>
      <h2 className="flex min-w-0 items-center gap-2 text-sm font-medium text-heading">
        <span className="truncate">{p.title || t('site.editor.untitled')}</span>
        <Badge variant={stateTone(p.state)}>{t(`site.pages.state.${p.state}`)}</Badge>
      </h2>
      {p.viewUrl && <a href={p.viewUrl} target="_blank" rel="noopener noreferrer" className={`${LINK} text-xs`}>{t('site.editor.view')}</a>}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {!p.readOnly && (
          <>
            <button type="button" className={BUTTON} disabled={!p.canUndo} onClick={p.onUndo} title={t('site.editor.undoHint')}>{t('site.editor.undo')}</button>
            <button type="button" className={BUTTON} disabled={!p.canRedo} onClick={p.onRedo} title={t('site.editor.redoHint')}>{t('site.editor.redo')}</button>
          </>
        )}
        {p.showDevices && (
          <>
            <DeviceSwitch device={p.device} onDevice={p.onDevice} overrides={p.overrides} />
            <select
              aria-label={t('site.canvas.zoom.label')}
              title={p.zoom === 'fit' ? t('site.canvas.zoom.fitHint') : t('site.canvas.zoom.label')}
              value={String(p.zoom)}
              onChange={e => {
                const value = e.target.value === 'fit' ? 'fit' : Number(e.target.value);
                if (isZoom(value)) p.onZoom(value);
              }}
              className={`${INPUT} w-auto py-1.5 text-xs`}
            >
              {ZOOMS.map(zoom => <option key={zoom} value={String(zoom)}>{zoomLabel(zoom)}</option>)}
            </select>
            {p.fullscreen ? (
              <button ref={exitButton} type="button" className={`${BUTTON} inline-flex items-center gap-1.5`} title={t('site.canvas.fullscreen.exitHint')} aria-keyshortcuts="Escape" onClick={() => p.onFullscreen(false)}>
                {EXIT_ICON}{t('site.canvas.fullscreen.exit')}
              </button>
            ) : (
              <button ref={toggleButton} type="button" className={`${BUTTON} inline-flex items-center gap-1.5`} title={t('site.canvas.fullscreen.hint')} aria-keyshortcuts="Control+Shift+F Meta+Shift+F" onClick={() => p.onFullscreen(true)}>
                {FULLSCREEN_ICON}{t('site.canvas.fullscreen.enter')}
              </button>
            )}
          </>
        )}
        <button type="button" className={BUTTON} aria-pressed={p.settingsOn} onClick={p.onSettings}>{t('site.editor.pageSettings')}</button>
        <button type="button" className={BUTTON} onClick={p.onRevisions}>{t('site.editor.revisions')}</button>
        {!p.readOnly && (
          <>
            <span role="status" aria-label={t('site.canvas.save.label')} data-state={p.saveState} title={p.saveState === 'invalid' ? (p.saveOff ?? undefined) : undefined} className={`shrink-0 text-xs ${CHIP_TONE[p.saveState]}`}>
              {chip[p.saveState]}
            </span>
            <button type="button" className={BUTTON} disabled={!!p.saveOff || p.saving || p.publishing} title={p.saveOff ?? t('site.editor.saveHint')} aria-keyshortcuts="Control+S Meta+S" onClick={p.onSave}>
              {p.saving ? t('site.editor.saving') : t('site.editor.save')}
            </button>
            {p.canPublish && (
              <button type="button" className={PRIMARY_BUTTON} disabled={(!!p.saveOff && p.dirty) || p.saving || p.publishing} title={p.dirty && p.saveOff ? p.saveOff : undefined} onClick={p.onSaveAndPublish}>
                {p.publishing ? t('site.editor.publishing') : t('site.editor.saveAndPublish')}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
