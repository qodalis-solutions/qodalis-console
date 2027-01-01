// Screenshots of Qodalis Console for the documentation site, written as WebP into src/assets/{console,guide,screenshots}.
//
//   node tools/screenshots.mjs            # every shot
//   ONLY=audit,logs node tools/screenshots.mjs
//   node tools/screenshots.mjs --check    # no browser: every <img src="assets/..."> of src/app resolves to a file
//   node tools/screenshots.mjs --prepare  # once on a fresh demo, then restart the demo (see site/README.md)
//
// Start the Node demo first (site/README.md, "Screenshots").
//
// Environment:
//   QD_URL        the server (default http://localhost:8047, the Node demo)
//   QD_ADMIN_URL  the Console (default <QD_URL>/qd/admin/)
//   QD_USER / QD_PASSWORD   sign-in (default root / root)
//   ONLY          comma-separated picture names (the file name without .webp; `console/audit` also works)
//   PLAYWRIGHT_PATH   a folder to import Playwright from, when it is not installed next to the site
//
// Desktop pictures are 1440x900 at 2x, phone pictures 390x844 at 2x, each under about 400 KB. The colour mode is
// forced through theme.json, so any server gives the same result. Seeding (screenshots-seed.mjs) looks things up before
// it creates them, so the script can run again and again on the same demo.
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const siteDir = fileURLToPath(new URL('..', import.meta.url));
const appDir = path.join(siteDir, 'src', 'app');
const assetsDir = path.join(siteDir, 'src', 'assets');

if (process.argv.includes('--check')) process.exit(await check() ? 0 : 1);

const server = (process.env.QD_URL ?? 'http://localhost:8047').replace(/\/$/, '');
const admin = process.env.QD_ADMIN_URL ?? `${server}/qd/admin/`;
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',').map((s) => s.trim().replace(/\.webp$/, ''))) : null;
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const MAX_BYTES = 400 * 1024;

const { chromium } = await importPlaywright();
const { Seeder } = await import('./screenshots-seed.mjs');

// -------------------------------------------------------------------------------------------------------------------
// Sign-in and the API
// -------------------------------------------------------------------------------------------------------------------
const login = await fetch(`${server}/api/v1/qd/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: process.env.QD_USER ?? 'root', password: process.env.QD_PASSWORD ?? 'root' }),
}).catch((e) => { throw new Error(`Cannot reach ${server}: ${e.message}. Start the demo first (site/README.md).`); });
if (!login.ok) throw new Error(`Sign-in failed: ${login.status} ${await login.text()}`);
const { token } = await login.json();

const seed = new Seeder({ server, token });

// --prepare: what only shows after a restart of the demo (a store plugin with a setup wizard, an expired secret)
if (process.argv.includes('--prepare')) {
    await seed.prepareForRestart();
    console.log('Prepared. Restart the demo now, then run the script again without --prepare.');
    process.exit(0);
}

const wanted = (name) => !only || only.has(name) || only.has(name.split('/').pop()) || [...only].some((o) => name.endsWith(`/${o}`));

// -------------------------------------------------------------------------------------------------------------------
// The pictures: { name: 'dir/file', viewport, mode, signedIn, prepare(), act(page, ctx) }
// -------------------------------------------------------------------------------------------------------------------
// ---------------------------------------------------------------------------------------------------------------------
// The list of pictures. Each: { name: 'dir/file', viewport?, mode?, signedIn?, blur?, prepare(seed), act(page, h), after?(seed) }
// act() puts the page in the state to photograph; it may return { clip } to keep only a part.
// ---------------------------------------------------------------------------------------------------------------------
const go = async (p, h, route) => { await p.goto(`${h.admin}${route}`); await h.settle(); };
const clickText = async (p, text, opts = {}) => { await p.getByText(text, { exact: opts.exact ?? true }).first().click(); await p.waitForTimeout(opts.wait ?? 600); };
const clickButton = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? true }).first().click(); await p.waitForTimeout(opts.wait ?? 600); };

const shots = [];
const add = (name, def) => shots.push({ name, ...def });

// ---------------------------------------------------------------------------------------------------------------------
// Site builder
// ---------------------------------------------------------------------------------------------------------------------
add('console/site-new-site', {
    prepare: (s) => s.removeGardenSites(),
    act: async (p, h) => {
        await go(p, h, 'x/site');
        await clickButton(p, 'New site');
        const dialog = p.getByRole('dialog');
        await dialog.locator('input').first().fill('Garden Studio');
        await clickButton(p, 'Next');
        await h.settle();
    },
});

add('console/site-overview', {
    prepare: async (s) => { s.state = await s.gardenSite({ publishes: 1 }); },
    act: async (p, h) => { await go(p, h, `x/site/${h.seed.state.site.id}`); },
});

add('console/site-page-editor', {
    prepare: async (s) => { s.state = await s.gardenSite({ publishes: 1 }); },
    act: async (p, h) => {
        const { site, pages } = h.seed.state;
        await go(p, h, `x/site/${site.id}/pages/${pages[0].id}`);
        await p.getByText('Hero', { exact: true }).first().click();
        await p.waitForTimeout(800);
    },
});

add('console/site-block-picker', {
    prepare: async (s) => { s.state = await s.gardenSite({ publishes: 1 }); },
    act: async (p, h) => {
        const { site, pages } = h.seed.state;
        await go(p, h, `x/site/${site.id}/pages/${pages[0].id}`);
        await clickText(p, 'Blocks');
        // Fold Layout and Content so the Marketing group is in view
        for (const g of ['Layout', 'Content', 'Media']) await p.getByText(g, { exact: true }).first().click().catch(() => {});
        await p.waitForTimeout(500);
    },
});

add('console/site-forms', {
    prepare: async (s) => { s.state = await s.gardenSite({ publishes: 1 }); await s.contactForm(s.state.site.id, 2); },
    act: async (p, h) => { await go(p, h, `x/site/${h.seed.state.site.id}?tab=forms`); },
});

add('console/site-address', {
    prepare: async (s) => { s.state = await s.gardenSite({ publishes: 0 }); },
    act: async (p, h) => {
        await go(p, h, `x/site/${h.seed.state.site.id}?tab=settings&section=address`);
        await p.getByText('On its own domain', { exact: true }).first().click();
        await p.waitForTimeout(500);
        await p.getByPlaceholder(/example\.com/i).first().fill('www.garden-studio.example.com').catch(() => {});
        // The path is optional: left empty, the site answers at the domain's root
        await p.getByLabel(/Path/).first().fill('').catch(() => {});
        await p.waitForTimeout(900);
    },
});

add('console/site-versions', {
    prepare: async (s) => { s.state = await s.gardenWithVersions(); },
    act: async (p, h) => { await go(p, h, `x/site/${h.seed.state.site.id}?tab=versions`); },
});

add('console/site-publish-dialog', {
    prepare: async (s) => {
        s.state = await s.gardenSite({ publishes: 1 });
        const { site, pages } = s.state;
        for (const i of [1, 2]) await s.touchPage(pages[i].id, (d) => { d.blocks.find((b) => b.type === 'richText').settings.body += ' We reply within two working days.'; });
        await s.site('POST', `/sites/${site.id}/pages`, { title: 'Care guide', slug: 'care-guide', document: { version: 1, blocks: [{ id: 'care-text', type: 'richText', settings: { body: 'How to look after a small garden through the seasons. (Draft)', align: 'left', width: 'normal' } }] } });
    },
    act: async (p, h) => {
        await go(p, h, `x/site/${h.seed.state.site.id}`);
        await clickButton(p, 'Publish…', { exact: false });
        await p.getByRole('dialog').locator('textarea').first().fill('Opening hours and a new care guide').catch(() => {});
        await p.waitForTimeout(500);
    },
});

add('console/site-publish-done', {
    prepare: async (s) => { s.state = await s.gardenSite({ publishes: 0 }); },
    act: async (p, h) => {
        await go(p, h, `x/site/${h.seed.state.site.id}`);
        await clickButton(p, 'Publish…', { exact: false });
        const dialog = p.getByRole('dialog');
        await dialog.getByRole('button', { name: /^Publish/ }).last().click();
        await p.getByText(/Version 1 is live/).first().waitFor({ timeout: 20000 });
        // The "Published version 1" toast goes away by itself
        await p.getByText('Published version 1', { exact: true }).waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
        await p.waitForTimeout(800);
    },
});

add('console/site-themes', {
    prepare: (s) => s.removeGardenSites(),
    act: async (p, h) => {
        await go(p, h, 'x/site');
        await clickText(p, 'Themes');
        await h.settle();
    },
});

// ---------------------------------------------------------------------------------------------------------------------
// The server's own pages
// ---------------------------------------------------------------------------------------------------------------------
add('console/audit', {
    prepare: (s) => s.activity(),
    act: (p, h) => go(p, h, 'x/audit'),
});

add('console/content', {
    prepare: (s) => s.articles(),
    act: (p, h) => go(p, h, 'x/content'),
});

add('console/data-explorer-workbench', {
    act: async (p, h) => {
        await go(p, h, 'x/data-explorer');
        await p.getByRole('button', { name: 'Got it' }).click({ timeout: 2000 }).catch(() => {});
        const editor = p.locator('.cm-content').first();
        await editor.click();
        await p.keyboard.type(
            'SELECT c.name, c.country, c.plan, COUNT(o.id) AS orders, ROUND(SUM(o.amount), 2) AS total FROM customers c JOIN orders o ON o.customer_id = c.id GROUP BY c.id ORDER BY total DESC LIMIT 5',
            { delay: 5 },
        );
        await clickButton(p, 'Run', { wait: 1500 });
        await h.settle();
    },
});

add('console/files', {
    prepare: (s) => s.files(),
    act: async (p, h) => {
        await go(p, h, 'x/filesystem');
        await p.getByText('documents', { exact: true }).first().click();
        await p.waitForTimeout(1200);
    },
});

// The Docker page needs a Docker daemon and the server's docker plugin (QD_DOCKER_ENDPOINT on the Node demo). The picture shows
// the containers named garden-* (start them: `docker run -d --name garden-web nginx:alpine`, `docker run -d --name garden-cache redis:alpine`),
// found through the page's search box so other containers of the machine stay out of it. Skipped when the daemon is not reachable.
add('console/docker', {
    skip: async (h) => {
        const res = await fetch(`${h.server}/api/v1/qd/docker/containers`, { headers: { Authorization: `Bearer ${h.token}` } }).catch(() => null);
        if (!res?.ok) return `the server has no reachable Docker daemon (${res ? res.status : 'no answer'}); start the demo with QD_DOCKER_ENDPOINT and Docker running`;
        const list = await res.json().catch(() => null);
        const items = Array.isArray(list) ? list : list?.containers ?? [];
        return items.some((c) => JSON.stringify(c).includes('garden-')) ? null : 'no garden-* containers are running (docker run -d --name garden-web nginx:alpine; docker run -d --name garden-cache redis:alpine)';
    },
    act: async (p, h) => {
        await go(p, h, 'x/docker');
        await clickText(p, 'Containers', { wait: 800 });
        await p.getByPlaceholder('Search containers').first().fill('garden-');
        await p.waitForTimeout(1000);
    },
});

add('console/logs', {
    prepare: async (s) => { await s.failingJob(); await s.logError(); },
    act: async (p, h) => {
        await go(p, h, 'logs');
        // Warnings and errors only (the start-up lines of the server are not the point)
        await clickButton(p, 'INFO', { wait: 700 });
    },
});

add('console/messaging', {
    prepare: (s) => s.messages(),
    act: (p, h) => go(p, h, 'x/messaging'),
});

add('console/notifications', {
    prepare: (s) => s.notificationsOneOfEach(),
    act: (p, h) => go(p, h, 'notifications'),
});

add('console/plugins-installed', {
    act: (p, h) => go(p, h, 'plugins'),
});

add('console/plugins-setup-wizard', {
    act: async (p, h) => {
        await go(p, h, 'plugins');
        await clickText(p, 'Continue setup', { wait: 1500 });
        await h.settle();
    },
});

add('console/plugins-store-confirm', {
    act: async (p, h) => {
        await go(p, h, 'plugins?tab=marketplace&kind=server');
        await p.getByPlaceholder('Search server plugins').fill('weather');
        await p.waitForTimeout(1500);
        await clickButton(p, 'Install', { wait: 1500 });
        await h.settle();
    },
});

add('console/sign-in-github', {
    signedIn: false,
    act: async (p, h) => {
        await p.goto(h.admin);
        await p.getByText(/Continue with GitHub/).first().waitFor({ timeout: 15000 });
        await h.settle();
    },
});

add('console/terminal', {
    act: async (p, h) => {
        await p.goto(`${h.admin}terminal`);
        await p.waitForTimeout(3000);
        await p.locator('.xterm').first().click();
        await p.keyboard.type('help', { delay: 30 });
        await p.keyboard.press('Enter');
        await p.waitForTimeout(2500);
    },
});

// ---------------------------------------------------------------------------------------------------------------------
// Retakes: the pictures that predate 3.1 (same names)
// ---------------------------------------------------------------------------------------------------------------------
add('console/overview', { act: async (p, h) => { await go(p, h, ''); await p.waitForTimeout(1500); } });
add('screenshots/overview-dark', { act: async (p, h) => { await go(p, h, ''); await p.waitForTimeout(1500); } });

add('console/overview-modules', {
    prepare: (s) => s.failingJob(),
    act: async (p, h) => {
        await go(p, h, '');
        await p.getByText('Needs attention', { exact: true }).first().scrollIntoViewIfNeeded();
        await p.mouse.wheel(0, 260);
        await p.waitForTimeout(800);
    },
});

add('console/users', {
    prepare: (s) => s.users(),
    act: (p, h) => go(p, h, 'x/users'),
});

add('console/jobs', {
    prepare: (s) => s.failingJob(),
    act: async (p, h) => { await go(p, h, 'jobs'); await p.waitForTimeout(800); },
});

add('console/new-password', {
    signedIn: false,
    blur: false,
    prepare: (s) => s.users(),
    act: async (p, h) => {
        await p.goto(h.admin);
        await p.getByLabel('Username').fill('carol');
        await p.getByLabel('Password').fill('carol-temp-2026');
        await p.getByRole('button', { name: 'Sign in', exact: true }).click();
        await p.getByText(/new password/i).first().waitFor({ timeout: 15000 });
        await h.settle();
    },
});

add('console/console-system-config', { act: (p, h) => go(p, h, 'system/config') });

add('screenshots/data-explorer', {
    act: async (p, h) => {
        await go(p, h, 'x/data-explorer');
        await p.getByRole('button', { name: 'Got it' }).click({ timeout: 2000 }).catch(() => {});
        await p.locator('.cm-content').first().click();
        await p.keyboard.type(
            'SELECT c.name, c.country, c.plan, COUNT(o.id) AS orders, ROUND(SUM(o.amount), 2) AS total FROM customers c JOIN orders o ON o.customer_id = c.id GROUP BY c.id ORDER BY total DESC LIMIT 5',
            { delay: 5 },
        );
        await clickButton(p, 'Run', { wait: 1500 });
    },
});

add('console/database', { act: (p, h) => go(p, h, 'x/databases/db/demo') });
add('console/database-migrations', { act: (p, h) => go(p, h, 'x/databases/db/demo/migrations') });

// The copies of the server: three demo processes share one event transport (see site/README.md)
add('console/system-server', {
    act: async (p, h) => {
        await go(p, h, 'system/server');
        await p.getByText('Copies of the server', { exact: true }).first().scrollIntoViewIfNeeded();
        await p.mouse.wheel(0, 330);
        await p.waitForTimeout(700);
    },
});


// ----- Flows and events guides -----
const registerFlows = (() => {
// Pictures of the flows and events guides (flows list and builder, tasks steps, debugger, runs, events pages).
//
// Seeding goes through the flows REST API (h.seed.api) and is idempotent: a flow is made once (by name), a run is started
// only when no run of that flow is waiting.

const FLOWS = '/api/v1/qd/flows';

const GARDEN_FLOWS = {
    'garden-booking-reminder': `name: garden-booking-reminder
title: Booking reminder
description: Waits a day, then reminds the studio of the visit.
trigger:
  type: manual
steps:
  - id: wait_a_day
    type: wait
    duration: 1d
    next: remind
  - id: remind
    type: notify
    title: Garden Studio
    message: A visit is booked for tomorrow.
`,
    'garden-await-visit': `name: garden-await-visit
title: Wait for the visit
description: Waits for the event that says the visit took place.
trigger:
  type: manual
steps:
  - id: visit
    type: wait_for_event
    event: garden:visit-done
    timeout: 7d
    next: thanks
    on_timeout: thanks
  - id: thanks
    type: notify
    title: Garden Studio
    message: The visit is done.
`,
    'garden-approve-quote': `name: garden-approve-quote
title: Approve a quote
description: Asks the administrators to approve a quote.
permissions: [flows:run]
trigger:
  type: manual
steps:
  - id: approve
    type: task
    title: Approve the quote for the courtyard garden
    description: The quote of Garden Studio for a small courtyard.
    actors:
      groups: [admin]
    outcomes:
      - name: approve
        title: Approve
        next: done
      - name: reject
        title: Reject
        style: danger
        next: done
    due: 2d
  - id: done
    type: end
`,
    'garden-quote-parent': `name: garden-quote-parent
title: Quote with a reminder
description: Starts the booking reminder and waits for it to end.
permissions: [flows:run]
trigger:
  type: manual
steps:
  - id: remind
    type: control.subflow
    flow: garden-booking-reminder
    wait: true
`,
    'garden-fetch-prices': `name: garden-fetch-prices
title: Fetch the plant prices
description: Asks a price list that is not there yet; tries again every hour.
permissions: [http:request]
trigger:
  type: manual
steps:
  - id: fetch
    type: http
    url: https://cli.qodalis.com/prices-not-published-yet
    expect_status: ["2xx"]
    retry:
      times: 5
      delay: 1h
      strategy: fixed
    timeout: 20s
`,
    'garden-one-at-a-time': `name: garden-one-at-a-time
title: One visit at a time
description: A visit is planned by one run at a time; the others queue.
limits:
  max_concurrent_runs: 1
  max_queued: 5
trigger:
  type: manual
steps:
  - id: plan
    type: wait
    duration: 1d
`,
};

async function flowsByName(seed) {
    const list = await seed.api(`${FLOWS}?size=100`);
    return new Map((list.items ?? list).map((f) => [f.name, f]));
}

/** Makes a flow from YAML when it does not exist, publishes and enables it. */
async function ensureFlow(seed, name, yaml, { enable = true } = {}) {
    let flow = (await flowsByName(seed)).get(name);
    if (!flow) {
        await seed.api(`${FLOWS}/import`, { method: 'POST', body: { yaml } });
        flow = (await flowsByName(seed)).get(name);
    }
    if (!flow.publishedVersion) await seed.api(`${FLOWS}/${flow.id}/publish`, { method: 'POST', body: {} });
    if (enable && !flow.enabled) await seed.api(`${FLOWS}/${flow.id}/enable`, { method: 'POST' });
    return (await flowsByName(seed)).get(name);
}

async function activeRuns(seed, flow, statuses = 'waiting,queued,running') {
    const r = await seed.api(`${FLOWS}/runs?flow=${encodeURIComponent(flow.id)}&status=${statuses}&size=50`);
    return r.items ?? [];
}

/** One waiting run of each kind: timer, event, task, subflow, retry, queue (and a debug pause). */
async function waitingRuns(seed) {
    const plan = [
        ['garden-booking-reminder', 1],
        ['garden-await-visit', 1],
        ['garden-approve-quote', 1],
        ['garden-quote-parent', 1],
        ['garden-fetch-prices', 1],
    ];
    const old = (await flowsByName(seed)).get('garden-one-at-a-time');
    if (old) for (const run of await activeRuns(seed, old)) await seed.api(`${FLOWS}/runs/${run.id}/cancel`, { method: 'POST', allow: [400, 404, 409] });
    for (const [name, count] of plan) {
        const flow = await ensureFlow(seed, name, GARDEN_FLOWS[name]);
        const have = (await activeRuns(seed, flow)).length;
        for (let i = have; i < count; i++) {
            await seed.api(`${FLOWS}/${flow.id}/run`, { method: 'POST', body: {} });
            // the second run of the queued flow needs the first one to have taken its place
            await new Promise((r) => setTimeout(r, 700));
        }
    }
    // the retry and the subflow wait are parked a moment after the start
    await new Promise((r) => setTimeout(r, 4000));
}

/** Two flows whose task trigger is refused (one is not granted tasks:use, one is not a member of its project), and a task that makes the refusal happen. */
const WARN_FLOWS = {
    'warn-digest': `name: warn-digest
title: Digest of new tasks
description: Writes a line to the log for every task made in the project DEMO.
trigger:
  type: trigger.task
  on: [created]
  project: DEMO
steps:
  - id: line
    type: log
    level: info
    message: "New task {{ trigger.input.task.ref }}"
`,
    'warn-checklist': `name: warn-checklist
title: Checklist for new tasks
description: Comments on every task made in the project DEMO.
permissions: [tasks:use]
trigger:
  type: trigger.task
  on: [created]
  project: DEMO
steps:
  - id: note
    type: tasks.comment
    with:
      ref: "{{ trigger.input.task.ref }}"
      body: "Please add a due date."
`,
};

async function refusedTriggers(seed) {
    let flows = await Promise.all(Object.entries(WARN_FLOWS).map(([name, yaml]) => ensureFlow(seed, name, yaml)));
    const pending = async () => {
        const map = await flowsByName(seed);
        return Object.keys(WARN_FLOWS).filter((n) => !map.get(n)?.lastTriggerError);
    };
    if ((await pending()).length) {
        await seed.api('/api/v1/qd/tasks/tasks', { method: 'POST', body: { project: 'DEMO', title: 'Order seed trays for spring', priority: 'low' } });
        for (let i = 0; i < 10 && (await pending()).length; i++) await new Promise((r) => setTimeout(r, 700));
    }
    return flows;
}

/** One dead letter in the group demo.always-fails: the event demo:fail (published by `demo fail-event`) fails three times, 5 s and 30 s apart. */
async function ensureDeadLetter(seed) {
    const dead = async () => ((await seed.api('/api/v1/qd/events/groups')).items ?? []).find((g) => g.group === 'demo.always-fails');
    let g = await dead();
    if (!g) throw new Error('the demo group demo.always-fails is not there (the demo of server-node is needed)');
    if (g.dead >= 1) return;
    if (g.pending === 0 && g.inFlight === 0) await seed.api('/api/qd/execute', { method: 'POST', body: { command: 'demo', chainCommands: ['fail-event'] } });
    for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        g = await dead();
        if (g.dead >= 1) return;
    }
    throw new Error('no dead letter appeared in the group demo.always-fails');
}

/** A few open event sockets (version 2: they say what they watch), so the Connections tab has people in it. */
async function openEventSockets(seed) {
    if (seed.sockets?.length) return;
    seed.sockets = [];
    await seed.users?.();
    const base = seed.server.replace(/^http/, 'ws');
    const plan = [['root', 'root', ['job:*', 'flow:*']], ['alice', 'alice-demo-2026', ['content:*']], ['alice', 'alice-demo-2026', ['demo:*', 'task:*']]];
    for (const [user, password, patterns] of plan) {
        const token = await seed.login(user, password);
        if (!token) continue;
        const ticket = (await seed.api('/api/v1/qd/sessions/ws-ticket', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })).ticket;
        const ws = new WebSocket(`${base}/ws/v2/qd/events?ticket=${ticket}`);
        await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('event socket refused')); setTimeout(resolve, 5000); });
        ws.send(JSON.stringify({ op: 'subscribe', id: 'pictures', patterns }));
        seed.sockets.push(ws);
    }
    await new Promise((r) => setTimeout(r, 800));
}
async function closeEventSockets(seed) {
    for (const ws of seed.sockets ?? []) try { ws.close(); } catch { /* already closed */ }
    seed.sockets = [];
}

/** Ends the paused debug runs of debug-me that earlier pictures (or a person) left. */
async function clearDebugRuns(seed) {
    const flow = (await flowsByName(seed)).get('debug-me');
    for (const run of await activeRuns(seed, flow)) await seed.api(`${FLOWS}/runs/${run.id}/cancel`, { method: 'POST', allow: [400, 404, 409] });
}

function register({ go, clickText, clickButton, add }) {
    // -------------------------------------------------------------------------------------------------------------
    // Runs list: what a run waits for
    // -------------------------------------------------------------------------------------------------------------
    add('guide/flows-waiting-texts', {
        prepare: waitingRuns,
        act: async (p, h) => {
            await go(p, h, 'x/flows/runs');
            await p.waitForTimeout(1500);
        },
    });

    add('guide/flows-runs-waiting-filter', {
        blur: false, // blurring would close the open list
        prepare: waitingRuns,
        act: async (p, h) => {
            await go(p, h, 'x/flows/runs');
            await p.getByRole('combobox', { name: 'Waiting for' }).first().click();
            await p.getByRole('listbox').first().waitFor({ timeout: 5000 });
            await p.waitForTimeout(600);
        },
    });

    // -------------------------------------------------------------------------------------------------------------
    // Tasks steps in the builder, and refused task triggers
    // -------------------------------------------------------------------------------------------------------------
    const builderOf = async (seed, name) => `x/flows/${(await flowsByName(seed)).get(name).id}/edit`;

    add('console/flows-tasks-palette', {
        act: async (p, h) => {
            await go(p, h, await builderOf(h.seed, 'demo-comment-on-done'));
            await p.getByPlaceholder('Search steps').waitFor();
            // scroll the step list (the column left of the canvas) until the group Tasks is at its top
            await p.evaluate(() => {
                const heads = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && e.textContent.trim().toLowerCase() === 'tasks' && e.getBoundingClientRect().x > 230 && e.getBoundingClientRect().x < 470);
                heads[0]?.scrollIntoView({ block: 'start' });
            });
            await p.waitForTimeout(700);
        },
    });

    add('console/flows-tasks-step-settings', {
        act: async (p, h) => {
            await go(p, h, await builderOf(h.seed, 'demo-comment-on-done'));
            await p.locator('.react-flow__node').filter({ hasText: 'cheer' }).first().click();
            await p.waitForTimeout(900);
        },
    });

    add('console/flows-trigger-warning-list', {
        prepare: refusedTriggers,
        act: async (p, h) => {
            await go(p, h, 'x/flows');
            await p.getByPlaceholder('Search').first().fill('warn');
            await p.waitForTimeout(1200);
        },
    });

    add('console/flows-trigger-error', {
        prepare: refusedTriggers,
        act: async (p, h) => {
            const id = (await flowsByName(h.seed)).get('warn-digest').id;
            await go(p, h, `x/flows/${id}`);
        },
    });

    // -------------------------------------------------------------------------------------------------------------
    // The debugger of the builder (flow debug-me)
    // -------------------------------------------------------------------------------------------------------------
    const prepareDebug = async (seed) => { await clearDebugRuns(seed); };

    /** Opens the builder of debug-me and starts a debug run from the Debug dialog. */
    const startDebugging = async (p, h, { amount, pause = true } = {}) => {
        await go(p, h, await builderOf(h.seed, 'debug-me'));
        await p.getByRole('button', { name: 'Debug', exact: true }).click();
        const dialog = p.getByRole('dialog');
        await dialog.waitFor();
        if (amount !== undefined) await dialog.getByRole('spinbutton').fill(String(amount));
        const box = dialog.getByRole('checkbox', { name: /Pause before the first step/ });
        if ((await box.isChecked()) !== pause) await box.click();
        await dialog.getByRole('button', { name: 'Start debugging' }).click();
        await p.getByRole('button', { name: 'Close debugging' }).waitFor({ timeout: 15000 });
        await p.waitForTimeout(1500);
    };
    const barText = (p) => p.locator('text=/Paused before|Completed|Running|Waiting/').first();

    add('guide/flows-debug-dialog', {
        prepare: prepareDebug,
        act: async (p, h) => {
            await go(p, h, await builderOf(h.seed, 'debug-me'));
            await p.getByRole('button', { name: 'Debug', exact: true }).waitFor();
        },
    });

    add('guide/flows-debug-paused-first', {
        prepare: prepareDebug,
        act: async (p, h) => {
            await startDebugging(p, h, { amount: 1500, pause: true });
            await p.getByText(/Paused before quote/).first().waitFor({ timeout: 10000 });
        },
        after: prepareDebug,
    });

    /** Paused before the step big: quote is done. */
    const atBreakpoint = async (p, h) => {
        await startDebugging(p, h, { amount: 1500, pause: true });
        await p.getByRole('button', { name: 'Set a breakpoint before big' }).click();
        await p.waitForTimeout(500);
        await p.getByRole('button', { name: 'Continue', exact: true }).click();
        await p.getByText(/Paused before big|big/, { exact: false }).first().waitFor();
        await p.waitForFunction(() => /before big|at big/i.test(document.body.innerText), null, { timeout: 15000 });
        await p.waitForTimeout(1200);
    };

    add('guide/flows-debug-breakpoint', { prepare: prepareDebug, act: atBreakpoint, after: prepareDebug });

    add('guide/flows-debug-panel', {
        prepare: prepareDebug,
        act: async (p, h) => {
            await atBreakpoint(p, h);
            await p.locator('.react-flow__node[data-id="quote"]').click({ position: { x: 40, y: 12 } });
            await p.waitForTimeout(1000);
        },
        after: prepareDebug,
    });

    /** A debug run that ran to the end (amount 500: quote, big, small, done). */
    const finishedRun = async (p, h) => {
        await startDebugging(p, h, { amount: 500, pause: false });
        await p.getByText(/Completed/).first().waitFor({ timeout: 20000 });
        await p.waitForTimeout(1000);
    };

    add('guide/flows-debug-run-detail', { prepare: prepareDebug, act: finishedRun, after: prepareDebug });

    add('guide/flows-step-trace', {
        prepare: prepareDebug,
        act: async (p, h) => {
            await finishedRun(p, h);
            await p.locator('.react-flow__node[data-id="big"]').click({ position: { x: 40, y: 12 } });
            await p.waitForTimeout(1000);
        },
        after: prepareDebug,
    });

    add('guide/flows-run-again', {
        prepare: async (seed) => {
            const flow = (await flowsByName(seed)).get('debug-me');
            const started = await seed.api(`${FLOWS}/${flow.id}/run`, { method: 'POST', body: { input: { amount: 500 } } });
            seed.runAgainId = started.runId;
            await new Promise((r) => setTimeout(r, 1500));
        },
        act: async (p, h) => {
            const flow = (await flowsByName(h.seed)).get('debug-me');
            await go(p, h, `x/flows/${flow.id}?tab=runs&run=${h.seed.runAgainId}`);
            await p.getByRole('button', { name: 'Run again with this input' }).click();
            await p.waitForTimeout(1000);
        },
    });

    // -------------------------------------------------------------------------------------------------------------
    // The Events page (the tab the guides call Delivery is Queues since 3.x)
    // -------------------------------------------------------------------------------------------------------------
    add('guide/events-catalog', { act: (p, h) => go(p, h, 'events?tab=catalog') });

    add('guide/events-connections', {
        prepare: openEventSockets,
        after: closeEventSockets,
        act: async (p, h) => { await go(p, h, 'events?tab=connections'); await p.waitForTimeout(1500); },
    });

    add('guide/events-delivery', {
        prepare: ensureDeadLetter,
        act: (p, h) => go(p, h, 'events?tab=queues'),
    });

    add('guide/events-dead-letters', {
        prepare: ensureDeadLetter,
        act: async (p, h) => {
            await go(p, h, 'events?tab=queues');
            await p.getByText('demo.always-fails', { exact: true }).first().click();
            await p.getByText('Last error').first().waitFor({ timeout: 10000 });
            // the section "Dead letters of <queue>", scrolled to the top of the page
            const heading = p.getByText('Dead letters of demo.always-fails').first();
            await heading.waitFor({ timeout: 10000 });
            await heading.evaluate((e) => e.scrollIntoView({ block: 'start' }));
            await p.mouse.wheel(0, -30);
            await p.waitForTimeout(1500);
        },
    });

    add('guide/events-live-picker', {
        act: async (p, h) => {
            await go(p, h, 'events?tab=live');
            await clickButton(p, 'Pick from the catalog', { wait: 1500 });
        },
    });

    add('guide/events-detail', {
        prepare: async (seed) => { seed.pings = 0; },
        act: async (p, h) => {
            await go(p, h, 'events?tab=live');
            await p.getByPlaceholder(/job:\*/).fill('demo:*');
            await clickButton(p, 'Add', { wait: 800 });
            const notes = ['Spring visit booked', 'Quote sent to the courtyard garden', 'Seeds ordered for the balcony'];
            for (const note of notes) {
                await h.seed.api('/api/v1/qd/events/publish', { method: 'POST', body: { type: 'demo:ping', data: { note } } });
                await p.waitForTimeout(500);
            }
            await p.getByText('demo:ping').first().waitFor({ timeout: 10000 });
            await p.getByText('demo:ping').first().click();
            await p.waitForTimeout(1200);
        },
    });
}

return register;
})();

// ----- Tasks and reports -----
const registerTasks = (() => {
// Pictures of the Tasks and Reports pages . Seeding goes through the REST API with seed.api().
const TASKS = '/api/v1/qd/tasks';
const day = 86400000;
const dateIn = (days) => new Date(Date.now() + days * day).toISOString().slice(0, 10);

/** Makes the DEMO project's tasks readable (people, due dates, priorities, a watcher) and a second project; made only when missing. */
async function seedTasks(seed) {
    if (seed.tasksSeeded) return;
    seed.tasksSeeded = true;
    const t = (path, opts) => seed.api(`${TASKS}${path}`, opts);
    const byTitle = async (key) => new Map(((await t(`/tasks?project=${key}&size=100`)).items ?? []).map((x) => [x.title, x]));
    const update = async (task, body) => t(`/tasks/${task.ref}`, { method: 'PUT', body: { expectedVersion: task.version, ...body } });
    const statuses = async (key) => new Map(((await t(`/projects/${key}/statuses`)).items ?? []).map((s) => [s.name, s.id]));

    // The second project: Garden Studio's own work
    const projects = (await t('/projects?archived=all')).items ?? [];
    if (!projects.some((p) => p.key === 'GARDEN')) {
        await t('/projects', { method: 'POST', body: { key: 'GARDEN', name: 'Garden Studio', description: 'Visits, plans and planting for the studio\u2019s clients.' } });
        await t('/projects/GARDEN/members', { method: 'PUT', body: { members: [{ kind: 'user', name: 'root', role: 'admin' }, { kind: 'user', name: 'alice', role: 'member' }] }, allow: [400, 409] });
    }

    // DEMO: people, dates, priorities
    let demo = await byTitle('DEMO');
    const want = {
        'Write the welcome page': { addAssignees: ['alice'], dueAt: dateIn(3), priority: 'medium' },
        'Fix the sign-in redirect': { addAssignees: ['root'], dueAt: dateIn(0), priority: 'high' },
        'Review the pricing copy': { addAssignees: ['root'], dueAt: dateIn(2), priority: 'medium' },
        'Plan the next release': { addAssignees: ['alice'], dueAt: dateIn(3), priority: 'urgent' },
    };
    for (const [title, body] of Object.entries(want)) {
        const task = demo.get(title);
        if (task && !task.assignees?.length) await update(task, body);
    }
    // Something extra for root: a task of its own in the work, one more watched
    const st = await statuses('DEMO');
    if (!demo.has('Publish the release notes')) {
        await t('/tasks', { method: 'POST', body: { project: 'DEMO', title: 'Publish the release notes', status: 'In progress', priority: 'high', assignees: ['root'], dueAt: dateIn(1) } });
    }
    if (!demo.has('Send the launch email')) {
        const made = await t('/tasks', { method: 'POST', body: { project: 'DEMO', title: 'Send the launch email', status: 'Review', priority: 'medium', assignees: ['alice'], dueAt: dateIn(0) } });
        // Moving it to Done makes the flow demo-comment-on-done comment on it
        await t(`/tasks/${made.ref}/move`, { method: 'POST', body: { statusId: st.get('Done') } });
        await new Promise((r) => setTimeout(r, 6000));
    }
    demo = await byTitle('DEMO');
    // A task made with a status name lands in the first column: put them where they belong
    for (const [title, status] of [['Publish the release notes', 'In progress']]) {
        const task = demo.get(title);
        if (task && task.status?.name !== status) await t(`/tasks/${task.ref}/move`, { method: 'POST', body: { statusId: st.get(status) } });
    }
    const watched = demo.get('Write the welcome page');
    if (watched) await t(`/tasks/${watched.ref}/watch`, { method: 'PUT', allow: [409] });

    // GARDEN: a few tasks
    const garden = await byTitle('GARDEN');
    const gst = await statuses('GARDEN');
    const gardenTasks = [
        ['Visit the Example Street courtyard', 'In progress', 'high', 'alice', 1],
        ['Draw the planting plan for the balcony', 'To do', 'medium', 'alice', 3],
        ['Order spring bulbs', 'Backlog', 'low', 'root', null],
    ];
    for (const [title, status, priority, who, due] of gardenTasks) {
        if (garden.has(title)) continue;
        const made = await t('/tasks', { method: 'POST', body: { project: 'GARDEN', title, priority, assignees: [who], ...(due !== null ? { dueAt: dateIn(due) } : {}) } });
        if (status !== 'Backlog' && gst.has(status)) await t(`/tasks/${made.ref}/move`, { method: 'POST', body: { statusId: gst.get(status) } });
    }
    // Existing tasks created before (all in the first column)
    for (const [title, status] of [['Visit the Example Street courtyard', 'In progress'], ['Draw the planting plan for the balcony', 'To do']]) {
        const task = garden.get(title);
        if (task && task.status?.name !== status && gst.has(status)) await t(`/tasks/${task.ref}/move`, { method: 'POST', body: { statusId: gst.get(status) } });
    }
}

function register({ go, clickText, clickButton, add }) {
    add('console/tasks-my-work', {
        prepare: seedTasks,
        act: async (p, h) => { await go(p, h, 'x/tasks'); },
    });

    add('console/tasks-board', {
        prepare: seedTasks,
        act: async (p, h) => {
            await go(p, h, 'x/tasks');
            await p.getByRole('tab', { name: 'Board' }).click();
            // Fold the menu so every column, Done included, fits in the width
            await p.getByRole('button', { name: /collapse|hide.*(menu|sidebar)/i }).first().click().catch(() => p.locator('aside button, nav button').filter({ hasText: '' }).last().click().catch(() => {}));
            await h.settle();
            // The board scrolls sideways: start at the first column
            await p.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.scrollWidth > el.clientWidth + 20 && getComputedStyle(el).overflowX !== 'visible' && el.clientWidth > 600) el.scrollLeft = 0; });
            await p.waitForTimeout(500);
        },
    });

    add('console/tasks-drawer-flow-comment', {
        prepare: seedTasks,
        act: async (p, h) => {
            await go(p, h, 'x/tasks');
            await p.getByRole('tab', { name: 'Board' }).click();
            await h.settle();
            await p.getByText('Send the launch email', { exact: true }).first().click();
            await p.getByText(/Flow: demo-comment-on-done/).first().waitFor({ timeout: 15000 });
            await h.settle();
        },
    });

    add('console/tasks-members-flow', {
        prepare: seedTasks,
        act: async (p, h) => {
            await go(p, h, 'x/tasks');
            await p.getByRole('tab', { name: 'Projects' }).click();
            await p.getByRole('button', { name: 'Settings' }).first().click();
            await h.settle();
            await p.getByText('Members', { exact: true }).first().click();
            await p.getByText('demo-comment-on-done').first().waitFor({ timeout: 15000 });
            await h.settle();
        },
    });

    add('console/tasks-project-settings', {
        prepare: seedTasks,
        act: async (p, h) => {
            await go(p, h, 'x/tasks');
            await p.getByRole('tab', { name: 'Projects' }).click();
            await p.getByRole('button', { name: 'Settings' }).first().click();
            await h.settle();
        },
    });

    add('console/tasks-projects', {
        prepare: seedTasks,
        act: async (p, h) => { await go(p, h, 'x/tasks'); await p.getByRole('tab', { name: 'Projects' }).click(); await h.settle(); },
    });

    add('console/reports-visual-builder', {
        act: async (p, h) => {
            await go(p, h, 'x/reports/new');
            await p.getByLabel('Id', { exact: false }).first().fill('revenue-by-country');
            await p.getByLabel('Title', { exact: false }).first().fill('Revenue by country');
            await clickButton(p, 'Add visual dataset', { wait: 1200 });
            await p.locator('fieldset [role=combobox]').nth(1).click();
            await p.waitForTimeout(700);
            await p.keyboard.type('orders');
            await p.waitForTimeout(500);
            await p.keyboard.press('Enter');
            await h.settle();
            await p.setViewportSize({ width: 1440, height: 1500 });
            const grow = async () => { await p.setViewportSize({ width: 1440, height: 2400 }); await p.waitForTimeout(500); };
            const fs = p.locator('fieldset').first();
            const pick = async (box, text, option) => {
                await box.click(); await p.waitForTimeout(400); await p.keyboard.type(text); await p.waitForTimeout(400);
                const o = p.getByRole('option', { name: option ?? text, exact: true });
                if (await o.count()) await o.first().click(); else await p.keyboard.press('Enter');
                await p.waitForTimeout(400);
            };
            // Columns: the week of an order and how many orders there were
            await fs.getByRole('button', { name: 'Add column' }).click();
            await p.waitForTimeout(500);
            await pick(fs.getByRole('combobox', { name: /^Column/ }).first(), 'created_at', 't0.created_at');
            await pick(fs.getByRole('combobox', { name: /Group dates by/ }).first(), 'Week');
            await fs.getByRole('button', { name: 'Add column' }).click();
            await p.waitForTimeout(500);
            await pick(fs.getByRole('combobox', { name: /^Column/ }).last(), '*');
            await pick(fs.getByRole('combobox', { name: /^Aggregate/ }).last(), 'Count');
            await fs.getByLabel('Row limit').fill('200').catch(() => fs.locator('input[type=number], input').last().fill('200'));
            await fs.getByRole('button', { name: 'Show query' }).click();
            await p.waitForTimeout(500);
            await fs.getByRole('button', { name: /^Preview/ }).click();
            await p.waitForTimeout(2500);
            await h.settle();
            await grow();
            await fs.scrollIntoViewIfNeeded();
            const box = await fs.boundingBox();
            return { clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } };
        },
    });

    add('console/reports-list', {
        act: async (p, h) => {
            await go(p, h, 'x/reports');
            // Favorites: star one report so the Favorites filter has something to show
            const row = p.getByRole('row').filter({ hasText: 'Sales overview' }).first();
            await row.getByRole('button').last().click().catch(() => {});
            await h.settle();
        },
    });

    add('console/reports-viewer-with-charts', {
        act: async (p, h) => {
            await go(p, h, 'x/reports/demo.sales');
            await p.getByText('Revenue per week', { exact: true }).first().waitFor({ timeout: 15000 });
            await p.waitForTimeout(1500);
        },
    });

    add('console/reports-overview-pin', {
        act: async (p, h) => {
            await go(p, h, 'x/reports/demo.sales');
            await p.getByText('Revenue per week', { exact: true }).first().waitFor({ timeout: 15000 });
            // Pin the stat and the chart (the pins live in the browser), then look at the Overview
            const pins = p.getByRole('button', { name: 'Pin to Overview' });
            await pins.nth(0).click();
            await p.waitForTimeout(400);
            await p.getByRole('button', { name: 'Pin to Overview' }).nth(2).click().catch(() => {});
            await p.waitForTimeout(400);
            await go(p, h, '');
            await p.getByText('Reports', { exact: true }).last().scrollIntoViewIfNeeded();
            await p.waitForTimeout(2500);
        },
    });

    add('console/reports-data-explorer-parameters', {
        act: async (p, h) => {
            await go(p, h, 'x/data-explorer');
            await p.getByRole('button', { name: 'Got it' }).click({ timeout: 2000 }).catch(() => {});
            await p.locator('.cm-content').first().click();
            await p.keyboard.type(
                'SELECT status, COUNT(*) AS orders, ROUND(SUM(amount), 2) AS total FROM orders WHERE created_at >= @from AND created_at < @to GROUP BY status',
                { delay: 5 },
            );
            await p.keyboard.press('Escape');
            // The parameters panel opens by itself for @from and @to: give them values and run
            const boxes = [];
            const inputs = p.locator('input:visible');
            for (let i = 0; i < await inputs.count(); i++) { const b = await inputs.nth(i).boundingBox(); if (b && b.x > 1100 && b.y > 200 && b.y < 500) boxes.push(inputs.nth(i)); }
            await boxes[0].fill('2026-12-01');
            await boxes[1].fill('2026-12-31');
            await clickButton(p, 'Run', { wait: 1500 });
            await h.settle();
        },
    });
}

return register;
})();

const helpers = { go, clickText, clickButton, add };
registerFlows(helpers);
registerTasks(helpers);
// The audit page first: later pictures add their own entries (sites, flows) to it
shots.sort((a, b) => (b.name === 'console/audit') - (a.name === 'console/audit'));

const todo = shots.filter((s) => wanted(s.name));
if (!todo.length) { console.log('Nothing to take (ONLY matches no picture).'); process.exit(0); }

const browser = await launch();
const encoder = await browser.newPage();
const written = [];
const failed = [];
try {
    for (const shot of todo) {
        try {
            const why = shot.skip ? await shot.skip({ server, token }) : null;
            if (why) { console.log(`SKIPPED ${shot.name}: ${why}`); continue; }
            await takeShot(shot);
        } catch (e) {
            failed.push({ name: shot.name, error: e.message.split('\n')[0] });
            console.error(`FAILED ${shot.name}: ${e.message.split('\n')[0]}`);
        }
    }
} finally {
    await seed.cleanup().catch(() => {});
    await browser.close();
}
for (const { name, size } of written) console.log(`${name.padEnd(48)} ${(size / 1024).toFixed(0).padStart(4)} KB`);
if (failed.length) { console.log(`\n${failed.length} failed: ${failed.map((f) => f.name).join(', ')}`); process.exitCode = 1; }

// -------------------------------------------------------------------------------------------------------------------

async function takeShot(shot) {
    const viewport = shot.viewport ?? DESKTOP;
    const phone = viewport === PHONE;
    const mode = shot.mode ?? 'dark';
    if (shot.prepare) await shot.prepare(seed);
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'Europe/Berlin' });
    await context.addInitScript(({ t, signedIn }) => {
        if (signedIn) localStorage.setItem('qd_admin_token', t);
        localStorage.setItem('qd_admin_locale', 'en');
    }, { t: token, signedIn: shot.signedIn !== false });
    // The server's scheme with its mode replaced, so the colour mode does not depend on the server's setting
    await context.route('**/qd/admin/theme.json', async (route) => {
        const response = await route.fetch().catch(() => null);
        const theme = response?.ok() ? await response.json().catch(() => ({})) : {};
        await route.fulfill({ json: { ...theme, mode } });
    });
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    try {
        const helpers = { admin, server, token, seed, settle: () => settle(page), viewport };
        const result = await shot.act(page, helpers);
        // The pointer rests in a corner, never over a card or a button
        await page.mouse.move(viewport.width - 2, viewport.height - 2);
        await settle(page, shot.settleMs);
        if (shot.blur !== false) await page.evaluate(() => { document.activeElement?.blur?.(); });
        const png = await page.screenshot(result?.clip ? { clip: result.clip } : undefined);
        const webp = await toWebp(png, shot.maxBytes ?? MAX_BYTES);
        const file = path.join(assetsDir, `${shot.name}.webp`);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, webp);
        written.push({ name: `${shot.name}.webp`, size: webp.length });
        if (problems.length) console.warn(`  ${shot.name}: ${problems.join('; ')}`);
    } catch (e) {
        // QD_SHOT_DEBUG=<folder>: what the page looked like when a picture failed
        if (process.env.QD_SHOT_DEBUG) await page.screenshot({ path: path.join(process.env.QD_SHOT_DEBUG, `${shot.name.replace(/\//g, '_')}-failed.png`) }).catch(() => {});
        throw e;
    } finally {
        await context.close();
        if (shot.after) await shot.after(seed);
    }
}

/** Waits for the page's requests, then for loading placeholders and spinners to be gone. */
async function settle(page, extra = 900) {
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForFunction(() => !document.querySelector('[aria-busy="true"], .animate-pulse, .animate-spin, [data-loading="true"], .skeleton'), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(extra);
}

/** PNG to WebP with the browser's own encoder, lowering the quality until the file fits. */
async function toWebp(png, maxBytes) {
    for (const quality of [0.82, 0.74, 0.66, 0.58, 0.5, 0.42]) {
        const base64 = await encoder.evaluate(async ({ data, quality: q }) => {
            const blob = await (await fetch(`data:image/png;base64,${data}`)).blob();
            const bitmap = await createImageBitmap(blob);
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
            canvas.getContext('2d').drawImage(bitmap, 0, 0);
            const webp = await canvas.convertToBlob({ type: 'image/webp', quality: q });
            const bytes = new Uint8Array(await webp.arrayBuffer());
            let binary = '';
            for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            return btoa(binary);
        }, { data: png.toString('base64'), quality });
        const buffer = Buffer.from(base64, 'base64');
        if (buffer.length <= maxBytes) return buffer;
        if (quality === 0.42) return buffer;
    }
}

async function launch() {
    // The Playwright browsers may not be downloaded: the system Chrome does the same job
    try { return await chromium.launch({ channel: 'chrome' }); } catch { return await chromium.launch(); }
}

async function importPlaywright() {
    const candidates = [process.env.PLAYWRIGHT_PATH, undefined, path.join(siteDir, '..', 'node_modules', 'playwright')].filter((c, i) => i === 1 || c);
    for (const c of candidates) {
        try {
            if (!c) return await import('playwright');
            const dir = path.resolve(c);
            const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
            const entry = typeof pkg.exports?.['.']?.import === 'string' ? pkg.exports['.'].import : (typeof pkg.exports?.['.']?.default === 'string' ? pkg.exports['.'].default : pkg.main ?? 'index.js');
            return await import(pathToFileURL(path.join(dir, entry)).href);
        } catch { /* try the next one */ }
    }
    throw new Error('Playwright is not installed. Run `npm install playwright` in the Console checkout or set PLAYWRIGHT_PATH to its folder.');
}

// -------------------------------------------------------------------------------------------------------------------
// --check: every image the pages name exists
// -------------------------------------------------------------------------------------------------------------------
async function check() {
    const files = [];
    await walk(appDir, files);
    const missing = [];
    const seen = new Set();
    for (const file of files) {
        const text = await readFile(file, 'utf8');
        for (const m of text.matchAll(/(?:src|\[src\]|\[attr\.src\])\s*=\s*["']?(assets\/[^"'\s>]+)|['"`](assets\/[\w./-]+\.(?:webp|png|jpe?g|gif|svg))['"`]/g)) {
            const ref = m[1] ?? m[2];
            if (!ref || /[${}]/.test(ref)) continue;
            const key = `${file}|${ref}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (!existsSync(path.join(siteDir, 'src', ref)) && !existsSync(path.join(siteDir, 'static', ref.replace(/^assets\//, '')))) missing.push({ file: path.relative(siteDir, file), ref });
        }
    }
    const refs = new Set([...seen].map((k) => k.split('|')[1]));
    if (missing.length) {
        console.error(`${missing.length} missing image(s):`);
        for (const m of missing) console.error(`  ${m.ref}   (${m.file})`);
        return false;
    }
    console.log(`All ${refs.size} images named by the pages exist.`);
    return true;
}

async function walk(dir, out) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full, out);
        else if (/\.(html|ts)$/.test(entry.name) && !/\.generated\.ts$/.test(entry.name)) out.push(full);
    }
}
