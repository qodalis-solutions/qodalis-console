import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import MessagingPage from './MessagingPage';
import { SERVER_PLUGIN } from './serverPlugin';

/** The Messaging page (`/x/messaging`): delivery log, templates, providers, suppressions, capture inbox, statistics. */
export default defineExtension(MessagingPage, { serverPlugin: SERVER_PLUGIN });
