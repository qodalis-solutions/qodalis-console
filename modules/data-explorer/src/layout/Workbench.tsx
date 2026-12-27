import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SplitPane, Tabs, tabId, useIsPhone } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { EDITOR_HEIGHT_RANGE, LEFT_WIDTH_RANGE, RESULTS_MIN_HEIGHT, defaultEditorHeight, type Layout } from '../state/layout';

export type Area = 'objects' | 'query' | 'results';
const AREAS: readonly Area[] = ['objects', 'query', 'results'];
const AREA_PREFIX = 'de-area';

export interface WorkbenchProps {
  /** The left pane: the source picker, the object tree (or the legacy schema list), Saved and History. */
  left: ReactNode;
  /** The tab strip, over the editor area. */
  strip: ReactNode;
  /** The editor area of the active tab. */
  editor: ReactNode;
  /** The results area of the active tab. */
  results: ReactNode;
  /** The whole area below the strip for a tab that has no editor (an object tab): replaces the editor and the results. */
  body?: ReactNode;
  layout: Layout;
  onLayout: (next: Layout) => void;
  /** The area shown on a phone (Objects, Query or Results), kept by the caller so a finished run can move to Results. */
  area: Area;
  onArea: (area: Area) => void;
}

/** A small button in the corner of an area: maximises it, or (when it is the maximised one) brings both areas back. */
function MaxButton({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className="absolute top-1 right-1 z-10 w-6 h-6 inline-flex items-center justify-center rounded-md text-subtle bg-surface/80 hover:text-text hover:bg-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span aria-hidden>{active ? '⤡' : '⤢'}</span>
    </button>
  );
}

/**
 * The page's layout: on a wide screen the left pane beside a column with the tab strip, the editor area and the results
 * area (draggable dividers, sizes in `layout`); on a phone three tabs (Objects, Query, Results) show one area at a time.
 */
export default function Workbench({ left, strip, editor, results, body, layout, onLayout, area, onArea }: WorkbenchProps) {
  const { t } = useI18n();
  const phone = useIsPhone();
  // The height of the column the editor and results share: the divider cannot push the results out of it
  const column = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  useEffect(() => {
    const el = column.current;
    if (!el) return;
    const read = () => setAvailable(el.clientHeight);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [phone, body !== undefined]);

  if (phone) {
    const labels: Record<Area, string> = { objects: t('dataExplorer.area_objects'), query: t('dataExplorer.area_query'), results: t('dataExplorer.area_results') };
    // An object tab has no results area: its rows are in the Query area
    const areas = body !== undefined ? AREAS.filter(id => id !== 'results') : AREAS;
    const shown: Area = body !== undefined && area === 'results' ? 'query' : area;
    return (
      <div className="flex flex-col min-w-0">
        <Tabs
          idPrefix={AREA_PREFIX}
          label={t('dataExplorer.areas')}
          tabs={areas.map(id => ({ id, label: labels[id] }))}
          active={shown}
          onChange={id => onArea(id as Area)}
        />
        <div role="tabpanel" aria-labelledby={tabId(AREA_PREFIX, shown)} className="min-w-0 pt-2">
          {shown === 'objects' && left}
          {shown === 'query' && <>{strip}{body ?? editor}</>}
          {shown === 'results' && results}
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-11rem)] min-h-[30rem] border border-border rounded-xl bg-surface overflow-hidden" role="group" aria-label={t('dataExplorer.workbench')}>
      <SplitPane
        direction="horizontal"
        size={layout.leftWidth}
        onSize={leftWidth => onLayout({ ...layout, leftWidth })}
        min={LEFT_WIDTH_RANGE.min}
        max={LEFT_WIDTH_RANGE.max}
        collapsed={layout.leftCollapsed}
        onCollapse={leftCollapsed => onLayout({ ...layout, leftCollapsed })}
        label={t('dataExplorer.resizeLeft')}
      >
        {left}
        <div className="flex flex-col h-full min-w-0">
          {strip}
          {body !== undefined ? (
            <div className="flex-1 min-h-0 overflow-hidden">{body}</div>
          ) : (
            <div className="flex-1 min-h-0" ref={column}>
              <SplitPane
                direction="vertical"
                size={layout.editorHeight ?? defaultEditorHeight(available)}
                onSize={editorHeight => onLayout({ ...layout, editorHeight })}
                min={EDITOR_HEIGHT_RANGE.min}
                max={available > 0 ? Math.max(EDITOR_HEIGHT_RANGE.min, Math.min(EDITOR_HEIGHT_RANGE.max, available - RESULTS_MIN_HEIGHT)) : EDITOR_HEIGHT_RANGE.max}
                label={t('dataExplorer.resizeEditor')}
                maximized={layout.maximized === 'editor' ? 'first' : layout.maximized === 'results' ? 'second' : null}
              >
                <div className="relative h-full">
                  {editor}
                  <MaxButton
                    label={layout.maximized === 'editor' ? t('dataExplorer.restoreAreas') : t('dataExplorer.maximizeEditor')}
                    active={layout.maximized === 'editor'}
                    onClick={() => onLayout({ ...layout, maximized: layout.maximized === 'editor' ? null : 'editor' })}
                  />
                </div>
                <div className="relative h-full">
                  {results}
                  <MaxButton
                    label={layout.maximized === 'results' ? t('dataExplorer.restoreAreas') : t('dataExplorer.maximizeResults')}
                    active={layout.maximized === 'results'}
                    onClick={() => onLayout({ ...layout, maximized: layout.maximized === 'results' ? null : 'results' })}
                  />
                </div>
              </SplitPane>
            </div>
          )}
        </div>
      </SplitPane>
    </div>
  );
}
