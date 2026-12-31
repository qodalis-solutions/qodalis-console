#!/usr/bin/env node
/**
 * The search index of the docs: plain JSON read by the shell's search box (no external service).
 *
 * From every docs page template, per page and per h2/h3 section: route, fragment, page title, heading and the
 * section's plain text (tags stripped, <pre> code and flow examples left out, entities decoded, `{{ 'key' | translate }}`
 * resolved). Writes git-ignored files under src/assets/search/:
 *   en.json         every page, from the English templates;
 *   <lang>.json     only the pages that have a translated body in that language (the others fall back to the English
 *                   entries in the browser).
 * Format: { v: 1, pages: [ { r: route, t: title, s: [ [fragment, heading, text], ... ] } ] }
 *
 *   node tools/build-search-index.mjs
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { findPages, pagesDir, root } from './build-page-translations.mjs';

const i18nDir = join(root, 'src/assets/i18n');
const outDir = join(root, 'src/assets/search');
const dictionary = (lang) => JSON.parse(readFileSync(join(i18nDir, `${lang}.json`), 'utf8'));
const en = dictionary('en');

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', mdash: '—', ndash: '–', hellip: '…', rarr: '→', larr: '←', laquo: '«', raquo: '»', times: '×', nearr: '↗', check: '✓' };
const decode = (s) =>
    s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
        if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
        return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? ' ';
    });

/** Plain text of a piece of template. */
function plain(html, dict) {
    return decode(
        html
            .replace(/\{\{\s*'([^']+)'\s*\|\s*translate\s*\}\}/g, (_, k) => ` ${dict[k] ?? en[k] ?? ''} `)
            .replace(/\{\{[\s\S]*?\}\}/g, ' ')
            .replace(/<[^>]+>/g, ' '),
    )
        .replace(/\s+/g, ' ')
        .trim();
}

/** The sections of a template: [{ fragment, heading, text }], the first one is what comes before the first h2/h3. */
function sections(template, dict) {
    const html = template
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<(pre|script|style|svg|docs-flow-example)\b[\s\S]*?<\/\1>/g, ' ')
        .replace(/<docs-flow-example\b[^>]*\/>/g, ' ')
        .replace(/<span\b[^>]*\bcode-label\b[^>]*>[\s\S]*?<\/span>/g, ' ')
        .replace(/<img\b[^>]*>/g, ' ');
    const title = plain(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? '', dict);
    const body = html.replace(/<h1\b[\s\S]*?<\/h1>/, ' ');
    const parts = body.split(/(<h[23]\b[^>]*>[\s\S]*?<\/h[23]>)/);
    const out = [{ fragment: '', heading: title, chunks: [parts[0]] }];
    for (let i = 1; i < parts.length; i += 2) {
        const open = parts[i].match(/^<h([23])\b([^>]*)>([\s\S]*?)<\/h[23]>$/);
        out.push({ fragment: open[2].match(/\bid\s*=\s*"([^"]+)"/)?.[1] ?? '', heading: plain(open[3], dict), chunks: [parts[i + 1] ?? ''] });
    }
    return {
        title,
        sections: out
            .map((s) => ({ fragment: s.fragment, heading: s.heading, text: plain(s.chunks.join(' '), dict) }))
            .filter((s) => s.text || s.heading),
    };
}

/** Route of every page template: from docs.module.ts and the module of each section. */
function routes() {
    const map = new Map(); // html file -> route
    const docsModule = readFileSync(join(root, 'src/app/pages/docs/docs.module.ts'), 'utf8');
    for (const m of docsModule.matchAll(/path:\s*'([^']+)',\s*loadChildren:[\s\S]*?import\('\.\/pages\/([^']+)\.module'\)/g)) {
        const moduleFile = join(pagesDir, `${m[2]}.module.ts`);
        const text = readFileSync(moduleFile, 'utf8');
        const imports = new Map([...text.matchAll(/import\s*\{\s*(\w+)\s*\}\s*from\s*'(\.[^']+\.component)'/g)].map((x) => [x[1], x[2]]));
        for (const r of text.matchAll(/path:\s*'([^']*)',\s*component:\s*(\w+)/g)) {
            const rel = imports.get(r[2]);
            if (!rel) continue;
            map.set(resolve(dirname(moduleFile), `${rel}.html`), `/docs/${m[1]}${r[1] ? `/${r[1]}` : ''}`);
        }
    }
    return map;
}

function main() {
    const routeOf = routes();
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    const indexes = { en: [] };
    const unmapped = [];
    for (const page of findPages()) {
        const route = routeOf.get(page.html);
        if (!route) {
            unmapped.push(relative(root, page.html));
            continue;
        }
        const entry = (file, dict) => {
            const { title, sections: list } = sections(readFileSync(file, 'utf8'), dict);
            return { r: route, t: title, s: list.map((s) => [s.fragment, s.heading, s.text]) };
        };
        indexes.en.push(entry(page.html, en));
        for (const lang of page.translations) {
            (indexes[lang] ??= []).push(entry(join(page.dir, `${page.name}.component.${lang}.html`), { ...en, ...dictionary(lang) }));
        }
    }
    let total = 0;
    for (const [lang, pages] of Object.entries(indexes)) {
        pages.sort((a, b) => a.r.localeCompare(b.r));
        const json = JSON.stringify({ v: 1, pages });
        writeFileSync(join(outDir, `${lang}.json`), json);
        const gz = gzipSync(json).length;
        total += gz;
        console.log(`search index ${lang}: ${pages.length} pages, ${pages.reduce((n, p) => n + p.s.length, 0)} sections, ${(json.length / 1024).toFixed(0)} KB (${(gz / 1024).toFixed(0)} KB gzip)`);
    }
    if (unmapped.length) console.warn(`search index: ${unmapped.length} page template(s) without a route, left out:\n  ${unmapped.join('\n  ')}`);
}

main();
