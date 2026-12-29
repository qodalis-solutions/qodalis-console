// Fails when a name from before the `qd` rename is left in a tracked file: `qcli`, `cli-server`, `Qodalis.Cli`,
// `qodalis_cli` (case-insensitive). Exceptions live in scripts/check-names.allow: whole files (`file <path> <reason>`,
// a path ending in `/` is a folder) and tokens that belong to the web CLI package, not the Console (`token <text> <reason>`).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// `qcli` (case-insensitive) already covers `Qcli` inside names, `X-Qcli`, `qcli_identity` and `vnd.qcli`.
// Then the server helpers renamed in 3.1 (`cliEtag` -> `qdEtag`, `cli_send_cached` -> `qd_send_cached`, `CliAdminBuilder`).
const FORBIDDEN = new RegExp(
  'qcli|cli-server|Qodalis\\.Cli|qodalis_cli|' +
    '\\bcli(Etag|WeakEtag|NotModified|SendCached|ResponseCache|ResponseCacheKey|ResponseUncacheable|ResponseNotStoredReason|ConfigConditionHolds|ConfigContext|ConfigOriginOf|ConfigValuesEqual|DatabaseName|EventBusFromBroadcast|EventBusWithSource|EventLimitProblem|EventPatternMatches|PermissionMatches|PluginConfigManifest)\\b|' +
    '\\bcli_(etag|weak_etag|not_modified|send_cached|response_cache_key|response_uncacheable|response_not_stored_reason|config_[a-z_]+|database_name|event_bus[a-z_]*|event_limit_problem|event_pattern_matches|permission_matches|admin_builder|audit_builder|jobs_builder|users_builder|portal_builder|public_api_builder|docs_builder)\\b|' +
    '\\bCLI_(SECRET_|CONFIG_(AUDIT|CHANGED|CHOICE|ENTRY|KEY|PROVIDER|SECRET|STORE)|SERVER_(PLUGIN|RESTART)|CONNECTION|NOTIFICATION|PLUGIN_(ID|LOAD)|INSTALLED_PLUGIN|UPDATES_)|' +
    '\\bCli(Admin|Audit|Jobs|Portal|PublicApi|Users|Docs)Builder\\b',
  'i',
);

const files = [];
const tokens = [];
for (const raw of readFileSync(join(root, 'scripts', 'check-names.allow'), 'utf8').split('\n')) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const [kind, value] = line.split(/\s+/);
  if (kind === 'file') files.push(value);
  else if (kind === 'token') tokens.push(value);
  else throw new Error(`check-names.allow: unknown entry "${line}"`);
}

const allowedFile = (path) => files.some((f) => (f.endsWith('/') ? path.startsWith(f) : path === f));
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 1 << 28 }).toString().split('\0').filter(Boolean);

const failures = [];
for (const path of tracked) {
  if (allowedFile(path) || /\.(webp|png|jpe?g|gif|ico|woff2?|ttf|wasm|pdf)$/i.test(path)) continue;
  let text;
  try { text = readFileSync(join(root, path), 'utf8'); } catch { continue; }
  if (text.includes('\0')) continue;
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    let rest = line;
    for (const token of tokens) rest = rest.split(token).join('');
    // A regular expression escapes its dots: `Qodalis\.Cli` is `Qodalis.Cli`
    if (FORBIDDEN.test(rest.replace(/\\/g, '')) || FORBIDDEN.test(path)) failures.push(`${path}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
}

if (failures.length) {
  console.error(`Names from before the qd rename (${failures.length}):\n${failures.slice(0, 60).join('\n')}`);
  process.exit(1);
}
console.log(`check-names: ${tracked.length} files, no old names.`);
