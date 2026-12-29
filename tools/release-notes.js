#!/usr/bin/env node
/**
 * Prints the GitHub release notes for a version: its CHANGELOG.md section
 * plus links to npm and to the diff from the previous release.
 *
 *   node tools/release-notes.js                  # version of the root package.json
 *   node tools/release-notes.js 1.0.0-beta.49
 *   node tools/release-notes.js --check          # only verify the section exists
 *   node tools/release-notes.js 3.0.0 --previous=1.0.0-beta.49
 *
 * The diff link starts at --previous (the last release); without it, at the
 * next older CHANGELOG.md section. --previous=none leaves the link out (the
 * first release: no older tag to compare with).
 *
 * Headings are `## 3.0.0`, `## v3.0.0` or `## [3.0.0](...) (date)`.
 * Exits with 1 when CHANGELOG.md has no section for the version.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = "https://github.com/qodalis-solutions/qodalis-console";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function currentVersion() {
  return JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"))
    .version;
}

/** `## 1.2.3`, `## v1.2.3` or `## [1.2.3](...) (date)` -> `1.2.3` */
function headingVersion(line) {
  const match = /^## \[?v?(\d[^\]\s)]*)/.exec(line);
  return match ? match[1] : undefined;
}

function changelogSection(version) {
  const lines = fs
    .readFileSync(path.join(root, "CHANGELOG.md"), "utf8")
    .split(/\r?\n/);
  const start = lines.findIndex((line) => headingVersion(line) === version);
  if (start < 0) return undefined;
  let end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  if (end < 0) end = lines.length;
  return {
    body: lines.slice(start + 1, end).join("\n").trim(),
    previous: end < lines.length ? headingVersion(lines[end]) : undefined,
  };
}

function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const version = args.find((a) => !a.startsWith("--")) || currentVersion();
  const previousArg = args.find((a) => a.startsWith("--previous="));

  const section = changelogSection(version);
  if (!section || !section.body) {
    console.error(
      `CHANGELOG.md has no "## ${version}" section: add the release notes before releasing.`,
    );
    process.exit(1);
  }
  if (check) {
    console.log(`CHANGELOG.md has release notes for ${version}.`);
    return;
  }

  const links = [
    `**npm:** [\`@qodalis/console@${version}\`](https://www.npmjs.com/package/@qodalis/console/v/${version}) and the other packages of this repository (\`@qodalis/console-kit\`, \`@qodalis/cli-server-portal\`, \`@qodalis/console-module-*\`) at ${version}`,
  ];
  const previous = previousArg
    ? previousArg.slice("--previous=".length).replace(/^v/, "")
    : section.previous;
  if (previous && previous !== "none") {
    links.push(
      `**Full diff:** [v${previous}...v${version}](${REPO}/compare/v${previous}...v${version})`,
    );
  }
  process.stdout.write(`${section.body}\n\n---\n\n${links.join("\n\n")}\n`);
}

main();
