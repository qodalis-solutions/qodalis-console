#!/usr/bin/env node
/**
 * Checks the translations of the site:
 *  - every src/assets/i18n/<lang>.json has exactly the keys of en.json;
 *  - every key the templates and the TypeScript use (a string literal that looks like `nav.docs`,
 *    `docs.flows.overview.title`, `sidebar.console`, ...) exists in en.json;
 *  - every translated page body (`<name>.component.<lang>.html`, see README) has the structure of its English file:
 *    the same heading ids, byte-identical <pre> blocks and code labels, the same links, images and flow examples, the
 *    same tables, and a `<!-- source: <hash> -->` first line. A hash that differs from the English file now only warns
 *    (the translation is stale).
 * Keys of en.json that nothing uses are listed as a warning.
 *
 *   node tools/check-i18n.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPages, findStrayTranslations } from './build-page-translations.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const i18nDir = join(root, 'src/assets/i18n');
const srcDir = join(root, 'src');
const NAMESPACES = ['nav', 'footer', 'docs', 'home', 'sidebar', 'ui'];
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

// ─── Translated page bodies ───
const sourceHash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);
const attrs = (html, names) =>
    [...html.matchAll(new RegExp(`(?:^|[\\s<])((?:\\[)?(?:${names.join('|')})(?:\\])?)\\s*=\\s*("[^"]*"|'[^']*')`, 'g'))].map((m) => `${m[1]}=${m[2]}`);
const flowExamples = (html) => [...html.matchAll(/<docs-flow-example\b([^>]*)>/g)].map((m) => m[1].replace(/\s+/g, ' ').trim());
const facts = (html) => ({
    'heading ids (h2, h3)': [...html.matchAll(/<h[23]\b[^>]*?\bid\s*=\s*"([^"]+)"/g)].map((m) => m[1]),
    'code blocks (<pre>)': [...html.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/g)].map((m) => m[1]),
    'code labels': [...html.matchAll(/<[^>]*\bclass="[^"]*\bcode-label\b[^"]*"[^>]*>([\s\S]*?)<\//g)].map((m) => m[1].trim()),
    'links and images (routerLink, fragment, href, src)': attrs(html, ['routerLink', 'fragment', 'href', 'src']).sort(),
    '<docs-flow-example> attributes': flowExamples(html).sort(),
    'tables (<table>)': (html.match(/<table\b/g) ?? []).length,
    'table rows (<tr>)': (html.match(/<tr\b/g) ?? []).length,
});
const short = (x) => JSON.stringify(x.length > 70 ? `${x.slice(0, 67)}...` : x);
/** What differs between two facts, for the message: the missing and extra items of a list, or the two numbers. */
function describe(en, mine) {
    if (!Array.isArray(en)) return `English ${en}, translated ${mine}`;
    const count = (list) => list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
    const e = count(en);
    const t = count(mine);
    const missing = [...e].flatMap(([x, n]) => Array(Math.max(0, n - (t.get(x) ?? 0))).fill(x));
    const extra = [...t].flatMap(([x, n]) => Array(Math.max(0, n - (e.get(x) ?? 0))).fill(x));
    if (!missing.length && !extra.length) return 'same items in another order';
    return [missing.length && `missing: ${missing.map(short).join(', ')}`, extra.length && `unexpected: ${extra.map(short).join(', ')}`].filter(Boolean).join('; ');
}

const pages = findPages();
const translatedCount = Object.fromEntries(langs.filter((l) => l !== 'en').map((l) => [l, 0]));
const stale = [];
for (const file of findStrayTranslations()) errors.push(`${relative(root, file)}: '${file.match(/\.component\.([a-z]+)\.html$/)[1]}' is not a language of the site`);
for (const page of pages) {
    const englishBuf = readFileSync(page.html);
    const english = facts(englishBuf.toString('utf8'));
    for (const lang of page.translations) {
        if (!langs.includes(lang)) continue;
        const file = join(page.dir, `${page.name}.component.${lang}.html`);
        const rel = relative(root, file);
        const text = readFileSync(file, 'utf8');
        translatedCount[lang]++;
        const first = text.split(/\r?\n/, 1)[0];
        const src = first.match(/^<!-- source: ([0-9a-f]{16}) -->$/);
        if (!src) {
            errors.push(`${rel}: the first line must be '<!-- source: <first 16 hex chars of the sha256 of ${page.name}.component.html> -->'`);
        } else if (src[1] !== sourceHash(englishBuf)) {
            stale.push(`${rel} (recorded ${src[1]}, English is ${sourceHash(englishBuf)})`);
        }
        if (!page.selector) errors.push(`${rel}: the English component has no selector, so the page cannot be found`);
        const mine = facts(text);
        for (const key of Object.keys(english)) {
            if (JSON.stringify(english[key]) === JSON.stringify(mine[key])) continue;
            errors.push(`${rel}: ${key} differ from the English file (${describe(english[key], mine[key])})`);
        }
    }
}
for (const [lang, n] of Object.entries(translatedCount)) {
    if (n) console.log(`check-i18n: page bodies in ${lang}: ${n} of ${pages.length} pages translated`);
}
console.log(`check-i18n: page bodies: ${Object.values(translatedCount).reduce((a, b) => a + b, 0)} translated file(s) in ${langs.length - 1} languages (the other pages fall back to English)`);
if (stale.length) console.warn(`check-i18n: ${stale.length} translated body(ies) are stale (translated from an earlier English version):\n  ${stale.join('\n  ')}`);

if (errors.length) {
    console.error(`check-i18n failed:\n  ${errors.join('\n  ')}`);
    process.exit(1);
}
console.log(`check-i18n: ${langs.length} languages, ${enKeys.size} keys, ${used.size} used in the sources: ok`);
