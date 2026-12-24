import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import FlowsPage from './FlowsPage';
import { SERVER_PLUGIN } from './serverPlugin';

/**
 * The Flows page (`/x/flows`): the list of flows (this release), and later the builder, the detail with versions and
 * runs, the run detail and the import page.
 */
export default defineExtension(FlowsPage, { serverPlugin: SERVER_PLUGIN });
