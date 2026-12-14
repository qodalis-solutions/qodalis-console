import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import ContentPage from './ContentPage';
import { SERVER_PLUGIN } from './serverPlugin';

/** The Content page (`/x/content`): articles and news links, feed importer sources, comment moderation, settings. */
export default defineExtension(ContentPage, { serverPlugin: SERVER_PLUGIN });
