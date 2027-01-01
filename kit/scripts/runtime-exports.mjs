// Writes dist/runtime-exports.json: the value exports of the kit's entry, which the Vite plugin (dist/vite.js) turns
// into the shim of `@qodalis/console-kit` in a module's build. Computed from the sources, so type-only exports are out.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { exportsOf } from '../dist/vite.js';

const kit = fileURLToPath(new URL('..', import.meta.url));
const exports = await exportsOf(`${kit}src/index.ts`);
writeFileSync(`${kit}dist/runtime-exports.json`, `${JSON.stringify({ exports }, null, 2)}\n`);
console.log(`runtime-exports.json: ${exports.length} names`);
