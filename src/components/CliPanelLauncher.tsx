import { useEffect, useState, type ComponentType } from 'react';
import { useDocumentTheme } from '../pages/extension/useDocumentTheme';
import CliPanelTab, { tabSide } from './CliPanelTab';
import { panelReserve, readCliPanelState, saveCliPanelState, type PanelReserve } from './cliPanelPrefs';

type PanelProps = { onReserve: (reserve: PanelReserve) => void };

/** The terminal panel's code (xterm, the CLI and its modules): a chunk of its own, fetched when the panel is first wanted. */
const loadPanel = () => import('./ConsoleCliPanel');

/**
 * The CLI panel on every page it is mounted on. While the panel is hidden (the first visit, or the viewer hid it) only
 * its small tab is drawn here, with none of the terminal's code; the code is imported when the viewer opens the tab, or at
 * once when the saved state says the panel was left open (or collapsed to its header). Then the real panel takes over,
 * opened, and draws the tab itself if the viewer hides it again. `onReserve` tells the layout how much room to leave.
 */
export default function CliPanelLauncher({ onReserve }: PanelProps) {
  const scheme = useDocumentTheme();
  const [position] = useState(() => readCliPanelState().position);
  // Asked for: by the viewer's click or by the saved state
  const [wanted, setWanted] = useState(() => !readCliPanelState().hidden);
  const [Panel, setPanel] = useState<ComponentType<PanelProps> | null>(null);

  useEffect(() => {
    if (!wanted || Panel) return;
    let cancelled = false;
    loadPanel().then(
      module => {
        if (!cancelled) setPanel(() => module.default);
      },
      error => {
        // The tab comes back, and a click tries again
        console.error('The CLI panel could not be loaded', error);
        if (!cancelled) setWanted(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [wanted, Panel]);

  // Before the real panel is there: the room the saved state asks for once it was wanted, nothing for the tab
  useEffect(() => {
    if (!Panel) onReserve(wanted ? panelReserve(readCliPanelState()) : { side: tabSide(position), px: 0 });
  }, [Panel, wanted, position, onReserve]);
  useEffect(() => () => onReserve({ side: 'bottom', px: 0 }), [onReserve]);

  if (Panel) return <Panel onReserve={onReserve} />;
  if (wanted) return null;
  return (
    <CliPanelTab
      position={position}
      scheme={scheme}
      onOpen={() => {
        // What the panel's own tab does: shown and expanded (the real panel reads this and opens)
        saveCliPanelState({ hidden: false, collapsed: false });
        setWanted(true);
      }}
    />
  );
}
