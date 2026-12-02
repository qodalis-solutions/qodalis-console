#!/usr/bin/env node
/**
 * Publishes the Console's packages once more under their names from before the rename to Qodalis Console, so hosts
 * and servers that still install the old names get this release too:
 *
 *   @qodalis/console                -> @qodalis/cli-server-dashboard
 *   @qodalis/console-kit            -> @qodalis/cli-server-dashboard-kit
 *   @qodalis/console-module-<id>    -> @qodalis/cli-dashboard-module-<id>
 *
 * For each package it packs the publishable contents (`npm pack`, after the build), unpacks them into a temporary
 * folder, swaps the name in package.json and puts a note pointing to the new name at the top of the README. Then it
 * prints the `npm deprecate` commands to run once the servers install the new names (not run here).
 *
 *   node scripts/publish-legacy.mjs             dry run (default): prepares the folders and says what it would publish
 *   node scripts/publish-legacy.mjs --publish   publishes each old-named package whose version is not on npm yet
 *   --keep                                      leaves the temporary folder (printed) for a look
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = new Set(process.argv.slice(2));
const publish = args.has('--publish');
const keep = args.has('--keep');
for (const arg of args) {
  if (!['--publish', '--dry-run', '--keep'].includes(arg)) {
    console.error(`Unknown option ${arg}. Use --dry-run (default), --publish, --keep.`);
    process.exit(2);
  }
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** The old name of a package of this repository, by its new name; null for one that was not renamed (the portal). */
function legacyName(name) {
  if (name === '@qodalis/console') return '@qodalis/cli-server-dashboard';
  if (name === '@qodalis/console-kit') return '@qodalis/cli-server-dashboard-kit';
  const module = /^@qodalis\/console-module-(.+)$/.exec(name);
  return module ? `@qodalis/cli-dashboard-module-${module[1]}` : null;
}

/** The root, the kit and every module: their folder, new name, old name and version. */
function packages() {
  const dirs = ['.', 'kit', ...readdirSync(join(ROOT, 'modules'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(ROOT, 'modules', entry.name, 'package.json')))
    .map((entry) => join('modules', entry.name))
    .sort()];
  return dirs.map((dir) => {
    const pkg = readJson(join(ROOT, dir, 'package.json'));
    const old = legacyName(pkg.name);
    if (!old) throw new Error(`${dir}: ${pkg.name} has no old name`);
    return { dir, name: pkg.name, old, version: pkg.version };
  });
}

const run = (cmd, argv, cwd) => execFileSync(cmd, argv, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** Whether `name@version` is on npm already. */
function published(name, version) {
  try {
    return run('npm', ['view', `${name}@${version}`, 'version'], ROOT).trim() === version;
  } catch {
    return false;
  }
}

function readmeNote({ name, old }) {
  return [
    `> **${old} is now [${name}](https://www.npmjs.com/package/${name}).**`,
    '> The Qodalis CLI servers\' admin UI is called Qodalis Console. This package is the same release published under',
    `> its old name, for hosts that still install it, while they move over; it will be deprecated. Install \`${name}\` instead.`,
    '',
    '',
  ].join('\n');
}

/** Packs `pkg` and unpacks it into `work/<n>`: the folder to publish, with the old name and the README note. */
function prepare(pkg, work, index) {
  const source = join(ROOT, pkg.dir);
  if (pkg.dir === '.' ? !existsSync(join(ROOT, 'dist')) : !existsSync(join(source, 'dist'))) {
    console.warn(`  ! ${pkg.dir}/dist is missing: run the builds first (npm run build, npm run build -w kit && npm run build -w modules)`);
  }
  const out = join(work, String(index));
  run('mkdir', ['-p', out], ROOT);
  const packed = JSON.parse(run('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', out], source));
  const tarball = join(out, packed[0].filename);
  run('tar', ['-xzf', tarball, '-C', out], ROOT);
  rmSync(tarball);
  const folder = join(out, 'package');
  const manifestFile = join(folder, 'package.json');
  const manifest = readJson(manifestFile);
  manifest.name = pkg.old;
  manifest.description = `Renamed to ${pkg.name}. ${manifest.description ?? ''}`.trim();
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  const readmeFile = join(folder, 'README.md');
  const readme = existsSync(readmeFile) ? readFileSync(readmeFile, 'utf8') : `# ${pkg.old}\n`;
  writeFileSync(readmeFile, readmeNote(pkg) + readme);
  return { folder, files: packed[0].files.length };
}

const work = mkdtempSync(join(tmpdir(), 'qodalis-console-legacy-'));
const list = packages();
console.log(`${publish ? 'Publishing' : 'Dry run (use --publish to publish)'}: ${list.length} packages under their old names, in ${work}\n`);
let failed = false;
try {
  list.forEach((pkg, index) => {
    const label = `${pkg.old}@${pkg.version} (from ${pkg.name}, ${pkg.dir})`;
    const { folder, files } = prepare(pkg, work, index);
    if (published(pkg.old, pkg.version)) {
      console.log(`- ${label}: already published, skipped`);
      return;
    }
    if (!publish) {
      console.log(`- ${label}: would publish ${files} files from ${folder}`);
      return;
    }
    try {
      execFileSync('npm', ['publish', folder, '--access', 'public', '--tag', 'latest'], { cwd: ROOT, stdio: 'inherit' });
      console.log(`- ${label}: published`);
    } catch {
      failed = true;
      console.error(`- ${label}: npm publish failed`);
    }
  });

  console.log('\nOnce the servers install the new names, deprecate the old ones:\n');
  for (const pkg of list) {
    console.log(`npm deprecate "${pkg.old}" "Renamed to ${pkg.name} (Qodalis Console). Install ${pkg.name} instead."`);
  }
} finally {
  if (keep) console.log(`\nKept ${work}`);
  else rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
