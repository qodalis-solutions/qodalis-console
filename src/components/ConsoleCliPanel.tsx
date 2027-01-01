import { useEffect, useRef, useState } from 'react';
import { CliConfigProvider, CliPanel } from '@qodalis/react-cli';
import type { ICliPanelRef } from '@qodalis/cli-core';
import type { CliEngine } from '@qodalis/react-cli';
import { useDocumentTheme } from '../pages/extension/useDocumentTheme';
import { useConsoleCli } from '../pages/terminal/useConsoleCli';
import CliPanelBoundary from './CliPanelBoundary';
import { panelReserve, readCliPanelState, saveCliPanelState, type CliPanelState, type PanelReserve } from './cliPanelPrefs';

/**
 * The web CLI's panel, on every page it is mounted on: hidden to its small tab on the first visit, remembered per
 * browser afterwards. The panel creates its engine (and connects) only when first opened, so a hidden one costs
 * nothing but the session check that picks its modules. `onReserve` tells the layout how much room to leave.
 */
export default function ConsoleCliPanel({ onReserve }: { onReserve: (reserve: PanelReserve) => void }) {
  return (
    <CliPanelBoundary>
      <Panel onReserve={onReserve} />
    </CliPanelBoundary>
  );
}

function Panel({ onReserve }: { onReserve: (reserve: PanelReserve) => void }) {
  const { options, services, modules, onReady } = useConsoleCli();
  const [state, setState] = useState(readCliPanelState);
  const ref = useRef<ICliPanelRef<CliEngine>>(null);
  const restored = useRef(false);
  const scheme = useDocumentTheme();

  // The panel has no onReady: every terminal it starts announces itself on the page
  useEffect(() => {
    const listener = (event: Event) => onReady((event as CustomEvent<CliEngine>).detail);
    document.addEventListener('qcli-terminal-ready', listener);
    return () => document.removeEventListener('qcli-terminal-ready', listener);
  }, [onReady]);

  const update = (change: Partial<CliPanelState>) => {
    saveCliPanelState(change);
    setState(prev => ({ ...prev, ...change }));
  };

  // A panel the viewer left expanded expands again (the panel starts its terminal only when opened, so this goes
  // through its API once the modules are known)
  useEffect(() => {
    if (modules === undefined || restored.current || !ref.current) return;
    restored.current = true;
    if (!state.hidden && !state.collapsed) ref.current.open();
  }, [modules, state.hidden, state.collapsed]);

  const reserve = panelReserve(state);
  useEffect(() => {
    onReserve(reserve);
  }, [onReserve, reserve.side, reserve.px]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onReserve({ side: 'bottom', px: 0 }), [onReserve]);

  // The session check picks the modules, which the terminal takes once: nothing shows until it answered
  if (modules === undefined) return null;
  return (
    <CliConfigProvider options={options} services={services}>
      <CliPanel
        ref={ref}
        modules={modules}
        options={{
          isHidden: state.hidden,
          isCollapsed: true,
          position: state.position,
          hideable: true,
          closable: false,
          resizable: true,
          // Tabs (titles, order, the active one) come back after a reload, kept in this browser under `console`
          persistTabs: true,
          panelId: 'console',
          // The Console's light/dark scheme, followed live (a theme chosen with the CLI's `theme` command still wins)
          theme: scheme,
        }}
        height={state.height}
        width={state.width}
        position={state.position}
        onHeightChange={height => update({ height })}
        onWidthChange={width => update({ width })}
        onPositionChange={position => update({ position })}
        onHiddenChange={hidden => update({ hidden })}
        onCollapsedChange={collapsed => update({ collapsed })}
      />
    </CliConfigProvider>
  );
}
