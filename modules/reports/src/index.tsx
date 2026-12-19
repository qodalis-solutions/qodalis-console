import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import PinnedCard from './PinnedCard';
import ReportsPage from './ReportsPage';
import { SERVER_PLUGIN } from './serverPlugin';

/**
 * The Reports page (`/x/reports`): the list, the viewer (parameters, blocks, export, runs, schedules) and the builder,
 * and an Overview card with the stat and chart blocks people pinned.
 */
export default defineExtension(ReportsPage, {
  serverPlugin: SERVER_PLUGIN,
  overview: { cards: [{ id: 'reports-pinned', size: 'full', component: PinnedCard }] },
});
