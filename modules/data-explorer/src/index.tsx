import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import DataExplorerPage from './DataExplorerPage';
import { SERVER_PLUGIN } from './serverPlugin';

export { sourceOf } from './url';

export default defineExtension(DataExplorerPage, { serverPlugin: SERVER_PLUGIN });
