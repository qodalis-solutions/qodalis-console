import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import { SERVER_PLUGIN } from './serverPlugin';
import { API } from './api';
import TasksPage from './TasksPage';

/**
 * The Tasks page (`/x/tasks`): My work, the board, the list and the projects of the tasks plugin; a task opens in a
 * drawer (`?task=DEMO-3`).
 */
export default defineExtension(TasksPage, {
  serverPlugin: SERVER_PLUGIN,
  // What waits for the person (My work, approvals included), next to the module's menu entry
  async menuBadge(context) {
    try {
      const response = await context.fetch(`${API}/my-work/count`, { quiet: true });
      if (!response.ok) return null;
      const answer = (await response.json()) as { total?: unknown };
      return typeof answer?.total === 'number' ? answer.total : null;
    } catch {
      return null;
    }
  },
  menuBadgeEvents: ['task:*', 'flow:task-*'],
});
