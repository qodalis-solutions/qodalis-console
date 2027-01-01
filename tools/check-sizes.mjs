#!/usr/bin/env node
// Checks a built Console (dist/) and its modules (modules/*/dist) against tools/size-budgets.json.
// Sizes are gzip bytes (level 9). Exits 1 when a file is over its budget or a rule is broken.
// Usage: node tools/check-sizes.mjs [--dist dist] [--modules modules] [--no-modules] [--budgets tools/size-budgets.json]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));

export const gzipSize = (buffer) => gzipSync(buffer, { level: 9 }).length;

/** Every file under `dir` as a posix path relative to it. */
export function listFiles(dir, prefix = '') {
  const out = [];
  for (const name of readdirSync(join(dir, prefix))) {
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(join(dir, rel)).isDirectory()) out.push(...listFiles(dir, rel));
    else out.push(rel);
  }
  return out;
}

/** The locale codes declared in kit/src/i18n/locales.ts. */
export function parseLocales(source) {
  return [...source.matchAll(/code:\s*'([a-z]{2,3}(?:-[A-Za-z]+)?)'/g)].map((m) => m[1]);
}

/** `assets/x.js` from an href such as `/qd/admin/assets/x.js`. */
const assetPath = (href) => {
  const i = href.indexOf('assets/');
  return i < 0 ? null : href.slice(i);
};

/** The entry script and the modulepreload links of dist/index.html. */
export function parseIndexHtml(html) {
  const entry = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => assetPath(m[1])).filter(Boolean);
  const preloads = [...html.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*\bhref="([^"]+)"/g)].map((m) => assetPath(m[1])).filter(Boolean);
  return { entry: entry[0] ?? null, preloads };
}

/** Relative specifiers of the static `import ... from "./x.js"`, `import "./x.js"` and `export ... from "./x.js"` of a chunk (not `import(...)`). */
export function staticImports(code) {
  const out = new Set();
  const re = /(?:^|[;}\s)])(?:import|export)\s*(?:[^'"()]*?from\s*)?["'](\.{1,2}\/[^"']+)["']/g;
  for (const m of code.matchAll(re)) out.add(m[1]);
  return [...out];
}

/** The files a chunk pulls in statically, itself included, as `assets/...` paths. */
export function staticClosure(distDir, start, extra = []) {
  const seen = new Set();
  const queue = [start, ...extra];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const full = join(distDir, file);
    if (!existsSync(full) || !file.endsWith('.js')) continue;
    for (const spec of staticImports(readFileSync(full, 'utf8'))) queue.push(posix.normalize(posix.join(posix.dirname(file), spec)));
  }
  return [...seen];
}

const row = (file, raw, gz, budget, problem) => ({ file, raw, gz, budget, ok: !problem, problem });

/**
 * Checks a built tree. Returns { rows, errors }: rows for the table, errors as sentences.
 * options: { distDir, modulesDir | null, budgets, locales: string[] }
 */
export function check({ distDir, modulesDir, budgets, locales }) {
  const rows = [];
  const errors = [];
  const fail = (message) => errors.push(message);
  const over = (name, gz, budget) =>
    `${name} is ${gz - budget} bytes over its budget (${gz} gzip bytes, budget ${budget}). To change the budget on purpose, edit ${name.startsWith('module ') ? `modules.budgets` : 'the matching entry'} in tools/size-budgets.json and say why in the PR.`;

  const indexPath = join(distDir, 'index.html');
  if (!existsSync(indexPath)) {
    fail(`${indexPath} does not exist: build the Console first (npm run build).`);
    return { rows, errors };
  }
  const files = listFiles(distDir);
  const { entry, preloads } = parseIndexHtml(readFileSync(indexPath, 'utf8'));
  if (!entry) {
    fail('dist/index.html names no entry script.');
    return { rows, errors };
  }

  // Entry chunk and everything it imports statically
  const closure = staticClosure(distDir, entry, preloads);
  let entryRaw = 0;
  let entryGz = 0;
  for (const file of closure) {
    if (!existsSync(join(distDir, file))) {
      fail(`${file} is imported by the entry but does not exist in ${distDir}.`);
      continue;
    }
    const buf = readFileSync(join(distDir, file));
    entryRaw += buf.length;
    entryGz += gzipSize(buf);
  }
  const entryBudget = budgets.entry.budget;
  const entryName = `entry ${entry}${closure.length > 1 ? ` (+${closure.length - 1} static imports)` : ''}`;
  rows.push(row(entryName, entryRaw, entryGz, entryBudget, entryGz > entryBudget));
  if (entryGz > entryBudget) fail(over(entryName, entryGz, entryBudget));
  if (closure.length > 1) {
    fail(`the entry imports ${closure.length - 1} chunk(s) statically (${closure.filter((f) => f !== entry).join(', ')}); they load before the first paint. Load them with import() instead.`);
  }

  // Single chunks by name pattern
  for (const chunk of budgets.chunks ?? []) {
    const re = new RegExp(chunk.pattern);
    const found = files.filter((f) => re.test(f));
    if (found.length === 0) {
      rows.push(row(`${chunk.name} (${chunk.pattern})`, 0, 0, chunk.budget, 'missing'));
      fail(`no ${chunk.name} chunk matches ${chunk.pattern} in ${distDir}.`);
      continue;
    }
    for (const file of found) {
      const buf = readFileSync(join(distDir, file));
      const gz = gzipSize(buf);
      rows.push(row(file, buf.length, gz, chunk.budget, gz > chunk.budget));
      if (gz > chunk.budget) fail(over(file, gz, chunk.budget));
      if (chunk.notStaticImportOfEntry && closure.includes(file)) {
        fail(`${file} (the ${chunk.name} chunk) is imported statically by the entry; it must be loaded with import() only when needed.`);
      }
    }
  }

  // One chunk per language except the source language
  const lang = budgets.languages;
  if (lang) {
    for (const code of locales.filter((c) => c !== lang.sourceLocale)) {
      const re = new RegExp(lang.pattern.replace('<lang>', code));
      const found = files.filter((f) => re.test(f));
      if (found.length === 0) {
        rows.push(row(`language ${code}`, 0, 0, lang.budget, 'missing'));
        fail(`the language chunk for "${code}" is missing in ${distDir} (pattern ${lang.pattern.replace('<lang>', code)}).`);
        continue;
      }
      for (const file of found) {
        const buf = readFileSync(join(distDir, file));
        const gz = gzipSize(buf);
        rows.push(row(file, buf.length, gz, lang.budget, gz > lang.budget));
        if (gz > lang.budget) fail(over(file, gz, lang.budget));
      }
    }
  }

  // Modules
  if (modulesDir && budgets.modules) {
    const rules = budgets.modules;
    const names = readdirSync(modulesDir)
      .filter((n) => existsSync(join(modulesDir, n, 'package.json')))
      .sort();
    for (const name of names) {
      const dist = join(modulesDir, name, 'dist');
      if (!existsSync(dist)) {
        fail(`module ${name} has no dist/: build it (cd modules/${name} && npx vite build).`);
        continue;
      }
      const present = listFiles(dist).sort();
      const extra = present.filter((f) => !rules.files.includes(f));
      const missing = rules.files.filter((f) => !present.includes(f));
      if (extra.length) fail(`module ${name}: dist/ holds unexpected file(s) ${extra.join(', ')}; it must hold only ${rules.files.join(' and ')}.`);
      if (missing.length) fail(`module ${name}: dist/ lacks ${missing.join(', ')}.`);
      const js = join(dist, 'extension.js');
      if (!existsSync(js)) continue;
      const buf = readFileSync(js);
      const gz = gzipSize(buf);
      const budget = rules.budgets[name];
      const label = `module ${name}`;
      if (budget === undefined) {
        rows.push(row(`modules/${name}/dist/extension.js`, buf.length, gz, undefined, 'no budget'));
        fail(`${label} has no budget (it is ${gz} gzip bytes): add "${name}": <bytes> to modules.budgets in tools/size-budgets.json (today's size plus about 10%).`);
      } else {
        rows.push(row(`modules/${name}/dist/extension.js`, buf.length, gz, budget, gz > budget));
        if (gz > budget) fail(over(label, gz, budget));
      }
      const text = buf.toString('utf8');
      for (const marker of rules.forbiddenMarkers ?? []) {
        if (text.includes(marker)) {
          fail(`${label} contains "${marker}": it bundles React DOM or CodeMirror. Those come from the Console's shared runtime: check the module's vite config (externals) and imports.`);
        }
      }
    }
    for (const name of Object.keys(rules.budgets)) {
      if (!names.includes(name)) fail(`tools/size-budgets.json has a budget for module "${name}" but modules/${name} does not exist: remove it.`);
    }
  }

  return { rows, errors };
}

export function formatTable(rows) {
  const head = ['file', 'raw', 'gzip', 'budget', 'status'];
  const body = rows.map((r) => [r.file, String(r.raw), String(r.gz), r.budget === undefined ? '-' : String(r.budget), r.ok ? 'ok' : r.problem === true ? 'OVER' : String(r.problem).toUpperCase()]);
  const all = [head, ...body];
  const widths = head.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  const line = (r) => r.map((c, i) => (i === 0 || i === 4 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ');
  return [line(head), widths.map((w) => '-'.repeat(w)).join('  '), ...body.map(line)].join('\n');
}

function parseArgs(argv) {
  const opts = { dist: 'dist', modules: 'modules', noModules: false, budgets: join(here, 'size-budgets.json') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dist') opts.dist = argv[++i];
    else if (a === '--modules') opts.modules = argv[++i];
    else if (a === '--no-modules') opts.noModules = true;
    else if (a === '--budgets') opts.budgets = argv[++i];
    else throw new Error(`unknown option ${a}`);
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const budgets = JSON.parse(readFileSync(opts.budgets, 'utf8'));
  const root = resolve(here, '..');
  const localesFile = join(root, budgets.languages?.locales ?? 'kit/src/i18n/locales.ts');
  const locales = budgets.languages ? parseLocales(readFileSync(localesFile, 'utf8')) : [];
  const { rows, errors } = check({
    distDir: opts.dist,
    modulesDir: opts.noModules ? null : opts.modules,
    budgets,
    locales,
  });
  if (rows.length) console.log(formatTable(rows));
  if (errors.length) {
    console.error(`\n${errors.length} size problem(s):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log('\nAll sizes are within their budgets.');
}

if (process.argv[1] && basename(process.argv[1]) === 'check-sizes.mjs') main();
