import { EmbeddedRouteDialog, useApi, useAsync, useConsole, type EmbedMessage } from '@qodalis/console-kit';
import { probeFlows } from './flowsApi';
import { useI18n } from './i18n';

/** Whether the flow editor can open over the page: the server has the flows plugin and the viewer may edit flows. Until it is known (or when not) the screens link to the Flows page instead. */
export function useFlowEditorAvailable(): boolean {
  const api = useApi();
  const { hasPermission } = useConsole();
  const probe = useAsync(() => probeFlows(api), [api]);
  return probe.data?.state === 'ready' && hasPermission('flows:edit');
}

/** The flow a framed editor reports: the id and the name of the flow it created or saved. */
export interface SavedFlow {
  id: string;
  name: string;
}

export const savedFlowOf = (message: EmbedMessage): SavedFlow | null =>
  message.type === 'qd:flow-saved' && typeof message.id === 'string' && message.id !== '' ? { id: message.id, name: typeof message.name === 'string' ? message.name : message.id } : null;

/**
 * The flow editor of the Flows page over the site builder (a large dialog with the page framed at `?embed=1`): a new flow (`/x/flows/new`, optionally with the first trigger asked for in the query)
 * or an existing one (`/x/flows/<id>/edit`). `onSaved` is called with each flow the editor creates or saves; "Done" in the editor closes the dialog.
 */
export default function FlowEditorDialog({ route, onSaved, onClose }: { route: string; onSaved?: (flow: SavedFlow) => void; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <EmbeddedRouteDialog
      open
      title={t('site.flowEditor.title')}
      route={route}
      loadingLabel={t('site.flowEditor.loading')}
      onClose={onClose}
      onMessage={message => {
        const flow = savedFlowOf(message);
        if (flow) onSaved?.(flow);
      }}
    />
  );
}
