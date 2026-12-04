import { describe, expect, it } from 'vitest';
import type { ContainerSpec } from './api';
import {
  MASK, bindAllowed, emptyForm, formToSpec, formatDuration, formatSize, joinCommand, normalizePath, parseDuration, parseSize, specToForm, validateSpec,
  type SpecContext,
} from './containerSpec';
import { splitCommand } from './format';
import { WEB_SPEC } from './test/fixtures';

const codes = (issues: Array<{ path: string; code: string }>) => issues.map(i => `${i.path}:${i.code}`);
const ALLOW: SpecContext = { allowPrivileged: true, bindMounts: ['/srv'] };
const STRICT: SpecContext = { allowPrivileged: false, bindMounts: ['/srv'] };

describe('sizes', () => {
  it('reads units as 1024-based bytes', () => {
    expect(parseSize('512m')).toBe(536870912);
    expect(parseSize('1g')).toBe(1073741824);
    expect(parseSize('64k')).toBe(65536);
    expect(parseSize(' 100 ')).toBe(100);
    expect(parseSize('1.5g')).toBe(1610612736);
    expect(parseSize('512MB')).toBe(536870912);
    expect(parseSize('-1')).toBe(-1);
    expect(parseSize('0')).toBe(0);
  });

  it('rejects what is not a size', () => {
    for (const bad of ['', 'm', '5x', '1.5', '12 34', 'abc']) expect(parseSize(bad), bad).toBeNull();
  });

  it('writes the shortest exact form', () => {
    expect(formatSize(536870912)).toBe('512m');
    expect(formatSize(1073741824)).toBe('1g');
    expect(formatSize(1610612736)).toBe('1536m');
    expect(formatSize(65536)).toBe('64k');
    expect(formatSize(100)).toBe('100');
    expect(formatSize(0)).toBe('0');
    expect(formatSize(-1)).toBe('-1');
    expect(parseSize(formatSize(123456789))).toBe(123456789);
  });
});

describe('durations', () => {
  it('reads ms, s, m and h (bare numbers are seconds)', () => {
    expect(parseDuration('30s')).toBe(30);
    expect(parseDuration('1m')).toBe(60);
    expect(parseDuration('2h')).toBe(7200);
    expect(parseDuration('500ms')).toBe(0.5);
    expect(parseDuration('30')).toBe(30);
    expect(parseDuration('1.5m')).toBe(90);
  });

  it('rejects what is not a duration', () => {
    for (const bad of ['', 's', '5x', '-3s', '1h30m']) expect(parseDuration(bad), bad).toBeNull();
  });

  it('writes the shortest exact form', () => {
    expect(formatDuration(30)).toBe('30s');
    expect(formatDuration(60)).toBe('1m');
    expect(formatDuration(90)).toBe('90s');
    expect(formatDuration(7200)).toBe('2h');
    expect(formatDuration(0.5)).toBe('500ms');
  });
});

describe('command lines', () => {
  it('splits like a shell and joins back to the same words', () => {
    for (const words of [['sh', '-c', "echo 'a b' && exit 3"], ['nginx', '-g', 'daemon off;'], ['say', 'he said "hi"', 'back\\slash'], [''], ['a', '', 'b']]) {
      expect(splitCommand(joinCommand(words)), JSON.stringify(words)).toEqual(words);
    }
    expect(joinCommand(['plain', 'words'])).toBe('plain words');
  });

  it('turns command and entrypoint lines into arrays, and [""] clears the entrypoint', () => {
    const form = { ...emptyForm(), image: 'x', command: `sh -c "echo 'a b'"`, entrypoint: "''" };
    const { spec } = formToSpec(form);
    expect(spec.command).toEqual(['sh', '-c', "echo 'a b'"]);
    expect(spec.entrypoint).toEqual(['']);
    expect(formToSpec({ ...emptyForm(), image: 'x' }).spec.command).toBeUndefined();
  });
});

describe('spec to form to spec', () => {
  it('round-trips a spec through the form', () => {
    const spec: ContainerSpec = { ...WEB_SPEC, command: ['nginx', '-g', 'daemon off;'], labels: { app: 'web' }, networks: [{ name: 'shop_default', aliases: ['w', 'www'] }], cpus: 1.5, tty: true };
    const back = formToSpec(specToForm(spec), { edit: true });
    expect(back.issues).toEqual([]);
    expect(back.spec).toEqual(spec);
  });

  it('shows sizes and durations with units and sends bytes and seconds', () => {
    const form = specToForm(WEB_SPEC);
    expect(form.memory).toBe('512m');
    expect(form.hcInterval).toBe('30s');
    const { spec } = formToSpec({ ...form, memory: '1g', hcInterval: '2m', mounts: [{ type: 'tmpfs', source: '', destination: '/tmp', readOnly: false, tmpfsSize: '64m' }] });
    expect(spec.memoryBytes).toBe(1073741824);
    expect(spec.healthcheck?.intervalSeconds).toBe(120);
    expect(spec.mounts).toEqual([{ type: 'tmpfs', destination: '/tmp', tmpfsSizeBytes: 67108864 }]);
  });

  it('reports a size that cannot be read and leaves it out', () => {
    const { spec, issues } = formToSpec({ ...emptyForm(), image: 'x', memory: '5x', shmSize: '64m' });
    expect(codes(issues)).toEqual(['memory:invalidSize']);
    expect(spec.memoryBytes).toBeUndefined();
    expect(spec.shmSizeBytes).toBe(67108864);
  });

  it('keeps the masked env value unless it is changed', () => {
    const form = specToForm(WEB_SPEC);
    const secret = form.env.find(r => r.name === 'DB_PASSWORD')!;
    expect(secret).toMatchObject({ value: '', masked: true });
    expect(formToSpec(form).spec.env).toEqual(['MODE=prod', `DB_PASSWORD=${MASK}`]);
    const changed = { ...form, env: form.env.map(r => (r === secret ? { ...r, value: 's3cret', masked: false } : r)) };
    expect(formToSpec(changed).spec.env).toEqual(['MODE=prod', 'DB_PASSWORD=s3cret']);
  });

  it('keeps an env value that contains "=" and a name without a value', () => {
    const form = specToForm({ image: 'x', env: ['URL=http://h/?a=b', 'FLAG'] });
    expect(form.env).toMatchObject([{ name: 'URL', value: 'http://h/?a=b' }, { name: 'FLAG', value: '' }]);
    expect(formToSpec(form).spec.env).toEqual(['URL=http://h/?a=b', 'FLAG=']);
  });

  it('a duplicate has no name, asks for hidden env values and does not share anonymous volumes', () => {
    const anonymous = 'a'.repeat(64);
    const spec: ContainerSpec = { ...WEB_SPEC, mounts: [{ type: 'volume', source: anonymous, destination: '/var/lib/x' }, { type: 'volume', source: 'pgdata', destination: '/data' }] };
    const form = specToForm(spec, { duplicate: true });
    expect(form.name).toBe('');
    expect(form.mounts.map(m => m.source)).toEqual(['', 'pgdata']);
    expect(form.env.find(r => r.name === 'DB_PASSWORD')).toMatchObject({ masked: false, needsValue: true });
    expect(codes(formToSpec(form).issues)).toEqual(['env.1.value:envNeedsValue']);
    const filled = { ...form, env: form.env.map(r => (r.needsValue ? { ...r, value: 'x' } : r)) };
    expect(formToSpec(filled).issues).toEqual([]);
  });

  it('skips blank rows and counts issues by the rows that are kept', () => {
    const form = { ...emptyForm(), image: 'x', ports: [{ ip: '', public: '', private: '', type: 'tcp' as const }, { ip: '', public: '80x', private: '80', type: 'tcp' as const }] };
    const { spec, issues } = formToSpec(form);
    expect(codes(issues)).toEqual(['ports.0.public:invalidNumber']);
    expect(spec.ports).toEqual([{ private: 80 }]);
  });

  it('an edit sends a limit or switch the form emptied as "no limit", and always the restart policy', () => {
    const original: ContainerSpec = { ...WEB_SPEC, tty: true, pidsLimit: 100 };
    const form = { ...specToForm(original), memory: '', tty: false, pidsLimit: '', restartPolicy: 'no' as const };
    const { spec } = formToSpec(form, { original, edit: true });
    expect(spec).toMatchObject({ memoryBytes: 0, tty: false, pidsLimit: 0, restartPolicy: 'no' });
    // A create has nothing to clear
    expect(formToSpec({ ...emptyForm(), image: 'x' }).spec).toEqual({ image: 'x', restartPolicy: 'no' });
  });

  it('writes the health check as NONE, CMD-SHELL or CMD', () => {
    const base = { ...emptyForm(), image: 'x' };
    expect(formToSpec(base).spec.healthcheck).toBeUndefined();
    expect(formToSpec({ ...base, hcMode: 'none' }).spec.healthcheck).toEqual({ test: ['NONE'] });
    expect(formToSpec({ ...base, hcMode: 'custom', hcTest: 'curl -f http://x', hcRetries: '3' }).spec.healthcheck).toEqual({ test: ['CMD-SHELL', 'curl -f http://x'], retries: 3 });
    expect(formToSpec({ ...base, hcMode: 'custom', hcKind: 'CMD', hcTest: 'pg_isready -U "my user"' }).spec.healthcheck).toEqual({ test: ['CMD', 'pg_isready', '-U', 'my user'] });
    expect(specToForm({ image: 'x', healthcheck: { test: ['CMD', 'a', 'b c'] } })).toMatchObject({ hcMode: 'custom', hcKind: 'CMD', hcTest: 'a "b c"' });
    expect(specToForm({ image: 'x', healthcheck: { test: ['NONE'] } }).hcMode).toBe('none');
  });

  it('only sends retries with the on-failure policy, and no platform on an edit', () => {
    const base = { ...emptyForm(), image: 'x', maxRetries: '5', platform: 'linux/arm64' };
    expect(formToSpec(base).spec).toMatchObject({ platform: 'linux/arm64' });
    expect(formToSpec(base).spec.maxRetries).toBeUndefined();
    expect(formToSpec({ ...base, restartPolicy: 'on-failure' }).spec.maxRetries).toBe(5);
    expect(formToSpec(base, { edit: true }).spec.platform).toBeUndefined();
  });
});

describe('validation', () => {
  const ok: ContainerSpec = { image: 'nginx' };

  it('accepts a minimal and a full spec', () => {
    expect(validateSpec(ok, STRICT)).toEqual([]);
    expect(validateSpec({ ...WEB_SPEC, privileged: undefined }, STRICT)).toEqual([]);
  });

  it('checks the image and the name', () => {
    expect(codes(validateSpec({ image: '' }, STRICT))).toEqual(['image:imageRequired']);
    expect(codes(validateSpec({ image: 'a b' }, STRICT))).toEqual(['image:imageInvalid']);
    expect(codes(validateSpec({ image: 'x'.repeat(256) }, STRICT))).toEqual(['image:imageInvalid']);
    expect(codes(validateSpec({ image: 'x', name: '-bad' }, STRICT))).toEqual(['name:nameInvalid']);
    expect(validateSpec({ image: 'x', name: 'good_name-1.2' }, STRICT)).toEqual([]);
    expect(codes(validateSpec({ image: 'x', workdir: 'app' }, STRICT))).toEqual(['workdir:workdirAbsolute']);
  });

  it('checks ports, env names and labels', () => {
    expect(codes(validateSpec({ image: 'x', ports: [{ private: 0 }, { private: 80, public: 70000 }, { private: 80, ip: 'nope' }] }, STRICT))).toEqual(['ports.0.private:portPrivate', 'ports.1.public:portPublic', 'ports.2.ip:portIp']);
    expect(validateSpec({ image: 'x', ports: [{ private: 80, public: 0, ip: '::1' }, { private: 53, type: 'udp', ip: '10.0.0.1' }] }, STRICT)).toEqual([]);
    expect(codes(validateSpec({ image: 'x', env: ['1BAD=x', 'OK=1'] }, STRICT))).toEqual(['env.0.name:envName']);
    expect(codes(validateSpec({ image: 'x', labels: { 'com.docker.compose.project': 'x' } }, STRICT))).toEqual(['labels.0.key:labelReserved']);
  });

  it('checks mounts against the bindMounts folders', () => {
    const bind = (source: string): ContainerSpec => ({ image: 'x', mounts: [{ type: 'bind', source, destination: '/d' }] });
    expect(validateSpec(bind('/srv'), STRICT)).toEqual([]);
    expect(validateSpec(bind('/srv/app/../data/'), STRICT)).toEqual([]);
    expect(codes(validateSpec(bind('/etc'), STRICT))).toEqual(['mounts.0.source:mountBindOutside']);
    expect(codes(validateSpec(bind('/srv/../etc'), STRICT))).toEqual(['mounts.0.source:mountBindOutside']);
    expect(codes(validateSpec(bind('/srvx'), STRICT))).toEqual(['mounts.0.source:mountBindOutside']);
    expect(codes(validateSpec(bind('/../etc'), STRICT))).toEqual(['mounts.0.source:mountBindOutside']);
    expect(codes(validateSpec(bind('/srv'), { ...STRICT, bindMounts: [] }))).toEqual(['mounts.0.source:mountBindNone']);
    expect(codes(validateSpec(bind('rel/path'), STRICT))).toEqual(['mounts.0.source:mountBindSource']);
    // An older server does not say: the server decides
    expect(validateSpec(bind('/etc'), { allowPrivileged: false })).toEqual([]);
    // A bind the container already has is not checked again
    expect(validateSpec(bind('/etc'), { ...STRICT, original: bind('/etc') })).toEqual([]);
    expect(codes(validateSpec({ image: 'x', mounts: [{ type: 'volume', source: 'v', destination: 'rel' }, { type: 'tmpfs', source: '/x', destination: '/t' }] }, STRICT))).toEqual(['mounts.0.destination:mountDestination', 'mounts.1.source:mountTmpfsSource']);
  });

  it('checks networks, limits and the health check', () => {
    expect(codes(validateSpec({ image: 'x', networkMode: 'none', networks: [{ name: 'n' }] }, ALLOW))).toEqual(['networks:networksWithMode']);
    expect(codes(validateSpec({ image: 'x', networkMode: 'container:db', networks: [{ name: 'n' }] }, ALLOW))).toEqual(['networks:networksWithMode']);
    expect(validateSpec({ image: 'x', networkMode: 'bridge', networks: [{ name: 'n' }] }, STRICT)).toEqual([]);
    expect(codes(validateSpec({ image: 'x', memoryBytes: 1000 }, STRICT))).toEqual(['memory:memoryMin']);
    expect(validateSpec({ image: 'x', memoryBytes: 0 }, STRICT)).toEqual([]);
    expect(validateSpec({ image: 'x', memoryBytes: 6291456, memorySwapBytes: -1 }, STRICT)).toEqual([]);
    expect(codes(validateSpec({ image: 'x', cpus: 0.001 }, STRICT))).toEqual(['cpus:cpusRange']);
    expect(codes(validateSpec({ image: 'x', cpus: 2000 }, STRICT))).toEqual(['cpus:cpusRange']);
    expect(validateSpec({ image: 'x', cpus: 0 }, STRICT)).toEqual([]);
    expect(codes(validateSpec({ image: 'x', maxRetries: 101 }, STRICT))).toEqual(['maxRetries:retriesRange']);
    expect(codes(validateSpec({ image: 'x', stopTimeoutSeconds: 4000 }, STRICT))).toEqual(['stopTimeout:stopTimeoutRange']);
    expect(codes(validateSpec({ image: 'x', healthcheck: { test: ['CMD-SHELL', ' '] } }, STRICT))).toEqual(['healthcheck.test:healthTest']);
    expect(validateSpec({ image: 'x', healthcheck: { test: ['NONE'] } }, STRICT)).toEqual([]);
    expect(codes(validateSpec({ image: 'x', extraHosts: ['nocolon'] }, STRICT))).toEqual(['extraHosts.0:extraHost']);
  });

  it('refuses unknown fields and counts over the limits', () => {
    expect(codes(validateSpec({ image: 'x', surprise: 1 } as unknown as ContainerSpec, STRICT))).toEqual(['surprise:unknownField']);
    expect(codes(validateSpec({ image: 'x', ports: Array.from({ length: 101 }, () => ({ private: 80 })) }, STRICT))).toEqual(['ports:portLimit']);
    expect(codes(validateSpec({ image: 'x', env: Array.from({ length: 201 }, (_, i) => `A${i}=1`) }, STRICT))).toEqual(['env:envLimit']);
  });

  it('needs allowPrivileged for the host-power settings, but keeps what the container already has', () => {
    const power: ContainerSpec = { image: 'x', privileged: true, capAdd: ['NET_ADMIN'], devices: [{ host: '/dev/x' }], securityOpt: ['seccomp=unconfined'], networkMode: 'host', pidMode: 'host', ipcMode: 'host', usernsMode: 'host', cgroupnsMode: 'host' };
    expect(codes(validateSpec(power, STRICT))).toEqual(['privileged', 'capAdd', 'devices', 'securityOpt', 'networkMode', 'pidMode', 'ipcMode', 'usernsMode', 'cgroupnsMode'].map(f => `${f}:needsPrivileged`));
    expect(validateSpec(power, ALLOW)).toEqual([]);
    // Unchanged: an existing privileged container stays privileged
    expect(validateSpec(power, { ...STRICT, original: power })).toEqual([]);
    // Widened: one more capability
    expect(codes(validateSpec({ ...power, capAdd: ['NET_ADMIN', 'SYS_TIME'] }, { ...STRICT, original: power }))).toEqual(['capAdd:needsPrivileged']);
    // Narrowed is fine
    expect(validateSpec({ image: 'x', privileged: false }, { ...STRICT, original: power })).toEqual([]);
  });
});

describe('paths', () => {
  it('normalizes and compares as text', () => {
    expect(normalizePath('/a//b/./c/')).toBe('/a/b/c');
    expect(normalizePath('/a/b/../c')).toBe('/a/c');
    expect(normalizePath('/../x')).toBeNull();
    expect(bindAllowed('/srv/app', ['/srv'])).toBe(true);
    expect(bindAllowed('/srv', ['/srv/'])).toBe(true);
    expect(bindAllowed('/srvapp', ['/srv'])).toBe(false);
    expect(bindAllowed('/anything', ['/'])).toBe(true);
    expect(bindAllowed('/srv', [])).toBe(false);
  });
});
