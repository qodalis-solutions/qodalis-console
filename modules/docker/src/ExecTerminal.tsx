import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { errorText, useConsole, useOpenSocket } from '@qodalis/console-kit';
import { WS_EXEC } from './api';
import { useDocker } from './DockerContext';
import { useI18n } from './i18n';
import { BUTTON, CARD } from './ui';

type Status = { state: 'connecting' | 'open' | 'closed'; message?: string };

/** ANSI colours with enough contrast on the light background (xterm's defaults are made for dark ones). */
const LIGHT_ANSI = {
  black: '#24292f', red: '#cf222e', green: '#116329', yellow: '#7d4e00', blue: '#0969da', magenta: '#8250df', cyan: '#1b7c83', white: '#57606a',
  brightBlack: '#57606a', brightRed: '#a40e26', brightGreen: '#1a7f37', brightYellow: '#633c01', brightBlue: '#0550ae', brightMagenta: '#6639ba', brightCyan: '#0e5a60', brightWhite: '#424a53',
};

/** The Console's colours for the terminal (CSS variables of the theme), so it follows light and dark. */
function terminalTheme(element: HTMLElement, mode: 'light' | 'dark'): NonNullable<ConstructorParameters<typeof Terminal>[0]>['theme'] {
  const css = getComputedStyle(element);
  const light = mode === 'light';
  const color = (token: string, fallback: string) => css.getPropertyValue(`--qcli-${token}`).trim() || fallback;
  return {
    background: color('background', light ? '#f9fafb' : '#0d1117'),
    foreground: color('heading', light ? '#111827' : '#e6edf3'),
    cursor: color('primary', light ? '#4f46e5' : '#58a6ff'),
    cursorAccent: color('background', light ? '#f9fafb' : '#0d1117'),
    selectionBackground: light ? 'rgba(79, 70, 229, 0.25)' : 'rgba(88, 166, 255, 0.35)',
    ...(light ? LIGHT_ANSI : {}),
  };
}

/**
 * An interactive shell in the container: xterm on `/ws/v1/qcli/docker/exec` (opened with the kit's ticketed socket).
 * The protocol is the shell socket's: the page sends `{type:'stdin', data}` and `{type:'resize', cols, rows}`; the server
 * sends `stdout`/`stderr` (`data`), `exit` (`code`), `error` (`message`) and `ready`. Closing the view closes the
 * socket, which ends the exec. Needs `docker:exec`.
 */
export default function ExecTerminal({ id }: { id: string }) {
  const { t } = useI18n();
  const openSocket = useOpenSocket();
  const { host } = useDocker();
  const { theme } = useConsole();
  const box = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>({ state: 'connecting' });
  const [session, setSession] = useState(0);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const term = new Terminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: 13,
      scrollback: 5000,
      theme: terminalTheme(element, theme),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(element);
    const refit = () => {
      try {
        fit.fit();
      } catch {
        // Not laid out yet (hidden): the next resize fits it
      }
    };
    refit();

    let socket: WebSocket | undefined;
    let disposed = false;
    let exited = false;
    let failure: string | undefined;
    const send = (message: Record<string, unknown>) => {
      if (socket && socket.readyState === 1) socket.send(JSON.stringify(message));
    };
    const input = term.onData(data => send({ type: 'stdin', data }));
    const resized = term.onResize(({ cols, rows }) => send({ type: 'resize', cols, rows }));
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(refit);
    observer?.observe(element);

    openSocket(WS_EXEC, { host, container: id, cols: term.cols, rows: term.rows })
      .then(ws => {
        if (disposed) {
          ws.close(1000);
          return;
        }
        socket = ws;
        ws.onopen = () => {
          setStatus({ state: 'open' });
          send({ type: 'resize', cols: term.cols, rows: term.rows });
          term.focus();
        };
        ws.onmessage = event => {
          let message: { type?: string; data?: string; code?: number; message?: string };
          try {
            message = JSON.parse(String(event.data));
          } catch {
            return;
          }
          if ((message.type === 'stdout' || message.type === 'stderr' || message.type === 'output') && typeof message.data === 'string') term.write(message.data);
          else if (message.type === 'exit') {
            exited = true;
            term.write(`\r\n\x1b[90m[${t('docker.term.exited', { code: message.code ?? 0 })}]\x1b[0m\r\n`);
          } else if (message.type === 'error') {
            failure = message.message ?? '';
            term.write(`\r\n\x1b[31m${failure}\x1b[0m\r\n`);
          }
        };
        ws.onclose = event => {
          if (disposed) return;
          setStatus({ state: 'closed', message: failure ? failure : exited ? t('docker.term.ended') : event.code === 1006 ? t('docker.term.refused') : t('docker.term.closed', { code: event.code }) });
        };
      })
      .catch(error => {
        if (!disposed) setStatus({ state: 'closed', message: errorText(error) });
      });

    return () => {
      disposed = true;
      observer?.disconnect();
      input.dispose();
      resized.dispose();
      socket?.close(1000);
      term.dispose();
    };
    // The terminal is rebuilt for another container, host or reconnect, and keeps its colours until then
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSocket, host, id, session, theme]);

  const reconnect = () => {
    setStatus({ state: 'connecting' });
    setSession(s => s + 1);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span
          role="status"
          className={status.state === 'open' ? 'text-success' : status.state === 'connecting' ? 'text-muted' : 'text-warning'}
        >
          {status.state === 'open' ? t('docker.term.connected') : status.state === 'connecting' ? t('docker.term.connecting') : status.message}
        </span>
        {status.state === 'closed' && <button type="button" className={BUTTON} onClick={reconnect}>{t('docker.term.reconnect')}</button>}
      </div>
      <div className={`${CARD} overflow-hidden p-2`} style={{ background: 'var(--qcli-background)' }}>
        <div ref={box} aria-label={t('docker.view.terminal')} className="h-[26rem] w-full" />
      </div>
    </div>
  );
}
