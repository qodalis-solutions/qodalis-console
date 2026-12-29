// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (...args) =>
    spawnSync(process.execPath, [path.join(root, 'tools/release-notes.js'), ...args], { encoding: 'utf8' });

describe('tools/release-notes.js', () => {
    const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

    it('has a CHANGELOG.md section for the current version', () => {
        const result = run('--check');
        expect(result.status).toBe(0);
        expect(result.stdout).toContain(version);
    });

    it('prints the section followed by the npm and diff links', () => {
        const result = run('3.0.0');
        expect(result.status).toBe(0);
        expect(result.stdout).toContain('**Version line:**');
        expect(result.stdout).not.toContain('Flows (`@qodalis/console-module-flows`)');
        expect(result.stdout).toContain('/package/@qodalis/console/v/3.0.0');
        expect(result.stdout).toContain('compare/v1.0.0-beta.49...v3.0.0');
    });

    it('uses --previous for the diff link', () => {
        const result = run('3.0.0', '--previous=v1.0.0-beta.33');
        expect(result.stdout).toContain('compare/v1.0.0-beta.33...v3.0.0');
    });

    it('fails for a version without a section', () => {
        const result = run('0.0.0-nope');
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('no "## 0.0.0-nope" section');
    });
});
