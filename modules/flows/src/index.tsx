import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import FlowsPage from './FlowsPage';
import { FlowsCard, failingFlows, flowEntries } from './overview';
import { SERVER_PLUGIN } from './serverPlugin';

/**
 * The Flows page (`/x/flows`): the list of flows, the builder (Visual and Code views) and import; later the detail
 * with versions and runs and the run detail.
 */
export default defineExtension(FlowsPage, {
  serverPlugin: SERVER_PLUGIN,
  overview: { cards: [{ id: 'flows', size: 'full', component: FlowsCard }], attention: failingFlows },
  palette: flowEntries,
});
