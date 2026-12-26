import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import { SERVER_PLUGIN } from './serverPlugin';
import TasksPage from './TasksPage';

/**
 * The Tasks page (`/x/tasks`): My work, the board, the list and the projects of the tasks plugin; a task opens in a
 * drawer (`?task=DEMO-3`).
 */
export default defineExtension(TasksPage, { serverPlugin: SERVER_PLUGIN });
