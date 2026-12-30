import { Badge } from '@qodalis/console-kit';
import type { PageState } from '../api';
import { useI18n } from '../i18n';
import { stateTone } from '../pagesView';
import { BUTTON, LINK, PRIMARY_BUTTON } from '../ui';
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
  /** Hidden on phones: the preview tab has the whole width there. */
  showDevices: boolean;
  settingsOn: boolean;
  canPublish: boolean;
  saving: boolean;
  publishing: boolean;
  /** Why Save is off (a text for the tooltip), or null when it is on. */
  saveOff: string | null;
  /** The live address of a published page. */
  viewUrl: string | null;
  onBack: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onDevice: (device: Device) => void;
  onSettings: () => void;
  onRevisions: () => void;
  onSave: () => void;
  onSaveAndPublish: () => void;
}

/** The editor's bar: back, the page's name and state, undo and redo, the device widths, page settings, revisions and the save actions. */
export default function EditorToolbar(p: EditorToolbarProps) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} onClick={p.onBack}>{t('site.editor.back')}</button>
      <h2 className="flex min-w-0 items-center gap-2 text-sm font-medium text-heading">
        <span className="truncate">{p.title || t('site.editor.untitled')}</span>
        <Badge variant={stateTone(p.state)}>{t(`site.pages.state.${p.state}`)}</Badge>
        {p.dirty && <span role="status" className="shrink-0 text-xs font-normal text-warning">{t('site.editor.unsaved')}</span>}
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
          <div role="group" aria-label={t('site.editor.devices')} className="inline-flex overflow-hidden rounded-lg border border-border">
            {DEVICES.map(device => (
              <button
                key={device}
                type="button"
                aria-pressed={p.device === device}
                onClick={() => p.onDevice(device)}
                className={`px-3 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${p.device === device ? 'bg-primary text-on-primary' : 'bg-control text-text hover:bg-control-hover'}`}
              >
                {DEVICE_WIDTH[device] ? t('site.editor.device.width', { name: t(`site.form.device.${device}`), width: DEVICE_WIDTH[device]! }) : t('site.editor.device.full')}
              </button>
            ))}
          </div>
        )}
        <button type="button" className={BUTTON} aria-pressed={p.settingsOn} onClick={p.onSettings}>{t('site.editor.pageSettings')}</button>
        <button type="button" className={BUTTON} onClick={p.onRevisions}>{t('site.editor.revisions')}</button>
        {!p.readOnly && (
          <>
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
