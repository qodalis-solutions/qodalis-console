#!/usr/bin/env node
/**
 * Checks the translations of the site:
 *  - every src/assets/i18n/<lang>.json has exactly the keys of en.json;
 *  - every key the templates and the TypeScript use (a string literal that looks like `nav.docs`,
 *    `docs.flows.overview.title`, `sidebar.console`, ...) exists in en.json.
 * Keys of en.json that nothing uses are listed as a warning.
 *
 *   node tools/check-i18n.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const i18nDir = join(root, 'src/assets/i18n');
const srcDir = join(root, 'src');
const NAMESPACES = ['nav', 'footer', 'docs', 'home', 'sidebar'];
/** Keys built at run time (`nav.theme.${mode}` in app.component.ts). */
const DYNAMIC = ['nav.theme.system', 'nav.theme.light', 'nav.theme.dark'];

const errors = [];
const load = (file) => JSON.parse(readFileSync(file, 'utf8'));

const langs = readdirSync(i18nDir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
const en = load(join(i18nDir, 'en.json'));
const enKeys = new Set(Object.keys(en));

for (const lang of langs) {
    if (lang === 'en') continue;
    const keys = new Set(Object.keys(load(join(i18nDir, `${lang}.json`))));
    const missing = [...enKeys].filter((k) => !keys.has(k));
    const extra = [...keys].filter((k) => !enKeys.has(k));
    if (missing.length) errors.push(`${lang}.json is missing ${missing.length} key(s): ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', ...' : ''}`);
    if (extra.length) errors.push(`${lang}.json has ${extra.length} key(s) that en.json lacks: ${extra.slice(0, 8).join(', ')}${extra.length > 8 ? ', ...' : ''}`);
    for (const [k, v] of Object.entries(load(join(i18nDir, `${lang}.json`)))) {
        if (typeof v !== 'string' || v.trim() === '') errors.push(`${lang}.json: the value of ${k} is empty`);
    }
}

function* walk(dir) {
    for (const name of readdirSync(dir)) {
        const file = join(dir, name);
        if (statSync(file).isDirectory()) {
            if (name !== 'assets') yield* walk(file);
        } else if (/\.(html|ts)$/.test(name) && !name.endsWith('.generated.ts')) {
            yield file;
        }
    }
}

const literal = new RegExp(`(['"])((?:${NAMESPACES.join('|')})\\.[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*)\\1`, 'g');
const used = new Map();
for (const file of walk(srcDir)) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(literal)) {
        if (!used.has(m[2])) used.set(m[2], relative(root, file));
    }
}
for (const key of DYNAMIC) used.set(key, 'app.component.ts');

for (const [key, file] of used) {
    if (!enKeys.has(key)) errors.push(`${file}: the key '${key}' is not in en.json`);
}
const unused = [...enKeys].filter((k) => !used.has(k));
if (unused.length) console.warn(`check-i18n: ${unused.length} key(s) of en.json are not used: ${unused.slice(0, 12).join(', ')}${unused.length > 12 ? ', ...' : ''}`);

if (errors.length) {
    console.error(`check-i18n failed:\n  ${errors.join('\n  ')}`);
    process.exit(1);
}
console.log(`check-i18n: ${langs.length} languages, ${enKeys.size} keys, ${used.size} used in the sources: ok`);
