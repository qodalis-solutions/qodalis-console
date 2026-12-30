import { useWebSocket } from '../context/WebSocketContext';
import { useI18n } from '../i18n';

/** The server connection: a dot and its state; `compact` (the icon rail) is the dot alone, named for screen readers. */
export default function ConnectionStatus({ compact = false }: { compact?: boolean }) {
  const { status } = useWebSocket();
  const { t } = useI18n();

  const colors = {
    connected: 'bg-success',
    disconnected: 'bg-error',
    reconnecting: 'bg-warning',
    connecting: 'bg-subtle',
  };

  if (compact) {
    return (
      <span
        role="img"
        aria-label={t(`nav.${status}`)}
        title={t(`nav.${status}`)}
        className={`mt-2 block w-1.5 h-1.5 rounded-full ${colors[status]}`}
      />
    );
  }

  return (
    <div className="flex items-center gap-1.5 mt-2 pl-9">
      <span className={`w-1.5 h-1.5 rounded-full ${colors[status]}`} />
      <span className="text-[11px] text-subtle">{t(`nav.${status}`)}</span>
    </div>
  );
}
