import { moduleTailwind } from '../tailwind.module.js';

/** The shared module config: the kit's preset, no preflight, utilities scoped to this module's own mounts (see modules/tailwind.module.js). */
export default moduleTailwind(import.meta.url);
