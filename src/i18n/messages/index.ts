import common from './common';
import nav from './nav';
import login from './login';
import overview from './overview';
import commands from './commands';
import plugins from './plugins';
import events from './events';
import eventsAdmin from './eventsAdmin';
import eventsStats from './eventsStats';
import eventsQueues from './eventsQueues';
import cache from './cache';
import copies from './copies';
import system from './system';
import config from './config';
import logs from './logs';
import terminal from './terminal';
import components from './components';
import serverEvents from './serverEvents';
import link from './link';
import extensions from './extensions';
import marketplace from './marketplace';
import restart from './restart';
import serverMarketplace from './serverMarketplace';
import notifications from './notifications';
import updates from './updates';
import dependencies from './dependencies';
import capabilities from './capabilities';
import access from './access';
import connections from './connections';
import secrets from './secrets';
import vault from './vault';
import vaultAdmin from './vaultAdmin';
import vaultMounts from './vaultMounts';
import errorPages from './errorPages';
import { identityMessages as identity } from '@qodalis/console-kit';

/** Every message namespace; keys are used as `namespace.key`. */
export const messages = {
  common, nav, login, overview, commands, plugins, events, eventsAdmin, eventsStats, eventsQueues, cache, copies, system, config, logs, terminal, components, serverEvents, link, extensions, marketplace, restart, serverMarketplace, notifications, updates, dependencies, capabilities, identity, access, connections, secrets, vault, vaultAdmin, vaultMounts, errorPages,
};
