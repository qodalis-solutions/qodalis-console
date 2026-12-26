import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import kit, { extensionScope } from '../kit/src/theme/tailwind-preset.ts';

/**
 * The ids a module is registered under in the Console, from its package.json: `qodalis.extensionIds` when it lists them
 * (one build registered more than once, as `users` is also `account`), else the name after `@qodalis/console-module-`
 * (or `@qodalis/cli-dashboard-module-`, the old package name). The servers register a module under that id, and the
 * Console marks the element it mounts the module into with it (`data-qcli-ext`).
 */
export function moduleExtensionIds(pkg) {
  const listed = pkg.qodalis?.extensionIds;
  if (Array.isArray(listed) && listed.length > 0) return listed;
  const match = /^@qodalis\/(?:console|cli-dashboard)-module-(.+)$/.exec(pkg.name ?? '');
  if (!match) throw new Error(`${pkg.name}: not a Console module package; list its ids in package.json qodalis.extensionIds`);
  return [match[1]];
}

/**
 * The Tailwind config every module (modules/<name>/tailwind.config.js) shares: the kit's preset (the Console's theme
 * tokens as colors), no preflight (the Console has its own base styles), and the utilities scoped to the module's own
 * mounts (`extensionScope`), so they never restyle the Console's other pages or another module that is loaded too.
 *
 * @param moduleUrl `import.meta.url` (a string or URL) of the module's tailwind.config.js
 */
export function moduleTailwind(moduleUrl) {
  const dir = dirname(fileURLToPath(String(moduleUrl)));
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  return {
    presets: [kit],
    content: ['./src/**/*.{ts,tsx}', '../../kit/src/components/**/*.tsx'],
    corePlugins: { preflight: false },
    important: extensionScope(moduleExtensionIds(pkg)),
  };
}
