import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import SitePage from './SitePage';
import { SERVER_PLUGIN } from './serverPlugin';

/** The Site page (`/x/site`): the site builder (sites, page tree, block editor, menus, uploads, forms, theme, versions, redirects, settings). */
export default defineExtension(SitePage, { serverPlugin: SERVER_PLUGIN });
