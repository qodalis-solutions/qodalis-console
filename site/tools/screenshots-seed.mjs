// Demo data for tools/screenshots.mjs, made through the server's REST API. Everything is looked up before it is
// created, so running the script again on the same demo changes nothing that is already right.
//
// Only invented, neutral data: alice, bob and carol at example.com, the site "Garden Studio" at /garden-studio.

import { deflateSync } from 'node:zlib';

export const SITE_NAME = 'Garden Studio';
export const SITE_PATH = '/garden-studio';

export class Seeder {
    constructor({ server, token }) {
        this.server = server;
        this.token = token;
        /** Sites made for one picture only: removed by cleanup(). */
        this.temporarySites = [];
    }

    /** A call to the server's API: JSON in, JSON out; a failed call throws with the answer. */
    async api(path, { method = 'GET', body, form, headers = {}, allow = [] } = {}) {
        const init = { method, headers: { Authorization: `Bearer ${this.token}`, ...headers } };
        if (form) init.body = form;
        else if (body !== undefined) { init.body = JSON.stringify(body); init.headers['Content-Type'] = 'application/json'; }
        const res = await fetch(`${this.server}${path}`, init);
        const text = await res.text();
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch { data = text; }
        if (!res.ok && !allow.includes(res.status)) throw new Error(`${method} ${path}: ${res.status} ${typeof data === 'string' ? data : JSON.stringify(data)}`.slice(0, 400));
        return res.ok ? data : { __status: res.status, ...(typeof data === 'object' && data ? data : { text: data }) };
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Site builder
    // ---------------------------------------------------------------------------------------------------------------
    site(method, path, body, opts = {}) { return this.api(`/api/v1/qd/site${path}`, { method, body, ...opts }); }

    async listSites() { return (await this.site('GET', '/sites')).items; }

    /** Deletes the sites of an earlier run (every site called Garden Studio or at /garden-studio*). */
    async removeGardenSites() {
        for (const s of await this.listSites()) {
            if (s.name.startsWith(SITE_NAME) || (s.pathPrefix ?? '').startsWith(SITE_PATH)) await this.site('DELETE', `/sites/${s.id}`, undefined, { allow: [404] });
        }
    }

    /**
     * A new Garden Studio site with its pages (and forms), published the given number of times. Returns { site, pages }.
     * `pages`: [{ title, slug, document, state? }]; the first is the home page.
     */
    async gardenSite({ path: pathPrefix = SITE_PATH, name = SITE_NAME, pages = gardenPages(), publishes = 0, themeId, baseUrl } = {}) {
        await this.removeGardenSites();
        let site = await this.site('POST', '/sites', {
            name, pathPrefix, title: SITE_NAME, description: 'Small gardens, designed with care.',
            ...(themeId ? { themeId } : {}), ...(baseUrl ? { baseUrl } : {}),
        });
        this.temporarySites.push(site.id);
        const made = [];
        for (const [i, p] of pages.entries()) {
            let page;
            if (i === 0) {
                page = await this.site('PUT', `/pages/${site.homePageId}`, { title: p.title, document: p.document, revision: 1 });
            } else {
                page = await this.site('POST', `/sites/${site.id}/pages`, { title: p.title, slug: p.slug, document: p.document });
            }
            made.push(page);
        }
        site = await this.site('GET', `/sites/${site.id}`);
        for (let n = 1; n <= publishes; n++) await this.publish(site.id, `Version ${n}`);
        return { site: await this.site('GET', `/sites/${site.id}`), pages: made };
    }

    /** Publishes a version: the given pages (default: every page that is not live or has changes) and a note. */
    async publish(siteId, note, pageIds) {
        const pages = (await this.site('GET', `/sites/${siteId}/pages`)).items ?? [];
        const publish = pageIds ?? pages.filter((p) => p.state !== 'published').map((p) => p.id);
        return this.site('POST', `/sites/${siteId}/publish`, { publish, ...(note ? { note } : {}) });
    }

    /** Changes the text of a page (a new revision), so a later publish lists it as changed. */
    async touchPage(pageId, mutate) {
        const page = await this.site('GET', `/pages/${pageId}`);
        const document = structuredClone(page.document);
        mutate(document);
        return this.site('PUT', `/pages/${pageId}`, { document, revision: page.revision });
    }

    /** Four versions (the first has a build warning: no address yet), the third live. */
    async gardenWithVersions() {
        const state = await this.gardenSite({ publishes: 1 });
        const { site, pages } = state;
        await this.site('PUT', `/sites/${site.id}`, { baseUrl: 'https://garden-studio.example.com', revision: (await this.site('GET', `/sites/${site.id}`)).revision });
        const notes = ['Opening hours on the contact page', 'New wording for the services'];
        for (const [i, note] of notes.entries()) {
            await this.touchPage(pages[(i % 2) + 1].id, (d) => { d.blocks.find((b) => b.type === 'richText').settings.body += ' '; });
            await this.publish(site.id, note, [pages[(i % 2) + 1].id]);
        }
        const versions = (await this.site('GET', `/sites/${site.id}/versions`)).items;
        const third = versions.find((v) => v.number === 3);
        await this.site('POST', `/versions/${third.id}/activate`, {});
        return state;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Accounts and activity
    // ---------------------------------------------------------------------------------------------------------------
    async login(username, password) {
        const res = await fetch(`${this.server}/api/v1/qd/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
        return res.ok ? (await res.json()).token : null;
    }

    /** alice (finance), bob (disabled), carol (must change her password) next to root; the demo's own ann is removed. */
    async users() {
        const u = (path, opts) => this.api(`/api/v1/qd/users${path}`, opts);
        const existing = new Set((await this.api('/api/v1/qd/users')).map((x) => x.name));
        if (existing.has('ann')) await u('/ann', { method: 'DELETE', allow: [404] });
        if (!existing.has('alice')) await u('', { method: 'POST', body: { name: 'alice', email: 'alice@example.com', groups: ['finance'], password: 'alice-demo-2026' } });
        if (!existing.has('bob')) await u('', { method: 'POST', body: { name: 'bob', email: 'bob@example.com', groups: ['it'], password: 'bob-demo-2026' } });
        await u('/bob', { method: 'PUT', body: { email: 'bob@example.com', disabled: true } });
        if (!existing.has('carol')) {
            await u('', { method: 'POST', body: { name: 'carol', email: 'carol@example.com', groups: ['it'], password: 'carol-demo-2026' } });
            // An administrator's password reset is temporary: carol must choose her own at the next sign-in
            await u('/carol/password', { method: 'PUT', body: { password: 'carol-temp-2026' } });
        }
    }

    /** A day of activity for the audit page: sign-ins, a group change and a deleted token. */
    async activity() {
        if (this.activityDone) return;
        this.activityDone = true;
        await this.users();
        for (const [n, p] of [['alice', 'alice-demo-2026'], ['alice', 'alice-demo-2026'], ['root', 'root'], ['alice', 'wrong-password']]) await this.login(n, p);
        const token = await this.api('/api/v1/qd/tokens', { method: 'POST', body: { name: 'ci-deploy', expiresInDays: 30, permissions: ['commands:execute'] } });
        if (token?.apiToken?.id) await this.api(`/api/v1/qd/tokens/${encodeURIComponent(token.apiToken.id)}`, { method: 'DELETE', allow: [404] });
        await this.api('/api/v1/qd/groups/it/members/alice', { method: 'POST', allow: [409] });
        await this.api('/api/v1/qd/groups/it/members/alice', { method: 'DELETE', allow: [404] });
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Content, files, messaging, jobs, plugins
    // ---------------------------------------------------------------------------------------------------------------
    /** Eight articles in mixed statuses (each made only when no article has its title yet). */
    async articles() {
        const have = new Set(((await this.api('/api/v1/qd/content/articles?size=100')).items ?? []).map((a) => a.title));
        const day = 86400000;
        const items = [
            ['Spring planting calendar', 'published', 'gardening'],
            ['How much light does a courtyard need?', 'published', 'design'],
            ['Five plants for a shady balcony', 'published', 'gardening'],
            ['Watering in a heat wave', 'published', 'care'],
            ['Our summer opening hours', 'draft', 'studio'],
            ['Autumn bulbs: what to order now', 'scheduled', 'gardening'],
            ['A year in a small garden', 'hidden', 'stories'],
            ['The 2025 workshop programme', 'archived', 'studio'],
        ];
        for (const [i, [title, status, category]] of items.entries()) {
            if (have.has(title)) continue;
            const body = { title, body: `${title}. Notes from the Garden Studio team.`, status, language: 'en', category, tags: [category] };
            if (status === 'scheduled') body.publishAt = new Date(Date.now() + 3 * day).toISOString();
            if (status === 'published') body.publishAt = new Date(Date.now() - (i + 1) * day).toISOString();
            await this.api('/api/v1/qd/content/articles', { method: 'POST', body, allow: [409] });
        }
    }

    /** Six files in /documents: a picture, a text file, a CSV, a JSON file, a Markdown note and a log. */
    async files() {
        await this.api('/api/qd/fs/mkdir', { method: 'POST', body: { path: '/documents' }, allow: [400, 409] });
        const ls = await this.api('/api/qd/fs/ls?path=/documents');
        if ((ls.entries ?? []).length >= 6) return;
        const files = {
            'garden-plan.png': makePng(640, 400),
            'notes.txt': 'Visit on Tuesday at 10:00.\nBring the planting plan and the soil samples.\n',
            'plants-spring.csv': 'plant,quantity,bed\nLavender,12,A\nSalvia,8,A\nFern,6,B\nHosta,10,B\n',
            'settings.json': JSON.stringify({ region: 'north', watering: 'drip', visits: 4 }, null, 2) + '\n',
            'README.md': '# Documents\n\nPlans and notes for the Garden Studio projects.\n',
            'visits.log': '2026-12-01 visit booked\n2026-12-08 visit done\n2026-12-15 quote sent\n',
        };
        for (const [name, content] of Object.entries(files)) {
            const form = new FormData();
            form.append('file', new Blob([content], { type: name.endsWith('.png') ? 'image/png' : 'text/plain' }), name);
            form.append('path', `/documents/${name}`);
            await this.api('/api/qd/fs/upload', { method: 'POST', form });
        }
    }

    /** Eight messages: delivered ones, one held back because its address bounced before (a suppression) and one cancelled. */
    async messages() {
        const m = (path, opts) => this.api(`/api/v1/qd/messaging${path}`, opts);
        const have = await m('/messages?size=1');
        if ((have.total ?? 0) >= 8) return;
        await m('/suppressions', { method: 'POST', body: { channel: 'email', address: 'old.address@example.com', reason: 'bounce', detail: 'Mailbox does not exist' }, allow: [409] });
        const mails = [
            ['alice@example.com', 'Welcome to Garden Studio', 'Thanks for getting in touch.'],
            ['bob@example.com', 'Your visit on Tuesday', 'We will be there at 10:00.'],
            ['carol@example.com', 'Your planting plan', 'The plan is attached.'],
            ['alice@example.com', 'Spring care reminder', 'Time to prune the roses.'],
            ['bob@example.com', 'Invoice 2026-014', 'The invoice for your visit.'],
        ];
        for (const [to, subject, text] of mails) await m('/send', { method: 'POST', body: { channel: 'email', to: [to], subject, text } });
        await m('/send', { method: 'POST', body: { channel: 'email', to: ['old.address@example.com'], subject: 'Your quote', text: 'The quote you asked for.' } });
        await m('/send', { method: 'POST', body: { channel: 'email', to: ['bob@example.com'], subject: 'Welcome back', text: 'Good to see you again.' } });
        const cancelled = await m('/send', { method: 'POST', body: { channel: 'email', to: ['carol@example.com'], subject: 'Maintenance notice', text: 'A short maintenance window tonight.', sendAt: new Date(Date.now() + 86400000).toISOString() } });
        if (cancelled?.id) await m(`/messages/${cancelled.id}/cancel`, { method: 'POST', allow: [400, 404, 409] });
        await new Promise((r) => setTimeout(r, 3000));
    }

    /** Jobs: a failing one (an address that answers 404), with tags; triggered once so the failure is on record. */
    async failingJob() {
        const jobs = await this.api('/api/v1/qd/jobs');
        let job = jobs.find((j) => j.name === 'nightly-export');
        if (!job) {
            const yaml = ['name: nightly-export', 'title: Nightly export', 'interval: 10m', 'group: reports', 'tags: [export, nightly]', 'permissions: [http:request]',
                'run:', '  type: http', '  url: https://cli.qodalis.com/export-does-not-exist', '  expect_status: ["2xx"]', 'timeout: 20s', 'notify_on_failure: true', ''].join('\n');
            await this.api('/api/v1/qd/jobs/definitions/import', { method: 'POST', body: { yaml, overwrite: true } });
            job = (await this.api('/api/v1/qd/jobs')).find((j) => j.name === 'nightly-export');
        }
        if (job && !job.lastRunStatus) {
            await this.api(`/api/v1/qd/jobs/${encodeURIComponent(job.id)}/trigger`, { method: 'POST' });
            await new Promise((r) => setTimeout(r, 5000));
        }
    }

    /** One ERROR line in the server's log: the demo's event handler that always fails ends as a dead letter after its retries (about a minute). */
    async logError() {
        const errors = async () => (await this.api('/api/v1/qd/logs?level=ERROR')).total ?? 0;
        if ((await errors()) > 0) return;
        await this.api('/api/qd/execute', { method: 'POST', body: { command: 'demo', chainCommands: ['fail-event'] }, allow: [400] });
        for (let i = 0; i < 24 && (await errors()) === 0; i++) await new Promise((r) => setTimeout(r, 5000));
    }

    /** Notifications for the picture: one of each severity unread (an expired secret, a plugin that needs setting up, a form with a new message). */
    async notificationsOneOfEach() {
        const site = await this.gardenSite({ publishes: 0 });
        await this.contactForm(site.site.id, 1);
        await new Promise((r) => setTimeout(r, 800));
        const list = (await this.api('/api/v1/qd/notifications')).items ?? [];
        // The failing job raises two errors of its own; one error of each kind is enough
        for (const n of list.filter((x) => /^jobs?[:.]|flows\.notify|^job/i.test(`${x.key} ${x.kind}`) || /Job .* failed/.test(x.title))) {
            await this.api(`/api/v1/qd/notifications/${encodeURIComponent(n.id)}`, { method: 'DELETE', allow: [404] });
        }
    }

    /** What needs a restart before it shows (run with --prepare, then restart the demo): a store plugin with a setup wizard and an expired secret. */
    async prepareForRestart() {
        const installed = await this.api('/api/v1/qd/server/marketplace/installed');
        if (!installed.some((p) => p.name === 'users-postgres')) await this.api('/api/v1/qd/server/marketplace/installed', { method: 'POST', body: { name: 'users-postgres' } });
        await this.api('/api/v1/qd/secrets/ci-deploy-key', { method: 'PUT', body: { value: 'demo-value-not-a-real-key', description: 'Deploy key of the CI', expiresAt: new Date(Date.now() - 86400000).toISOString() } });
    }

    /** The Contact form of a site (name, e-mail, message) and a few visitor submissions. */
    async contactForm(siteId, submissions = 0) {
        const form = await this.site('POST', `/sites/${siteId}/forms`, {
            name: 'Contact',
            notify: true,
            fields: [
                { name: 'name', label: 'Name', type: 'text', required: true },
                { name: 'email', label: 'Email', type: 'email', required: true },
                { name: 'message', label: 'Message', type: 'textarea', required: true },
            ],
        });
        const visitors = [
            { name: 'Alice Example', email: 'alice@example.com', message: 'Could you design a small courtyard garden? It gets sun in the morning only.' },
            { name: 'Bob Sample', email: 'bob@example.com', message: 'We would like a quote for seasonal care of a back garden.' },
        ];
        for (const v of visitors.slice(0, submissions)) {
            await this.api(`/api/qd/site/public/forms/${form.id}`, { method: 'POST', body: v, headers: { Accept: 'application/json' } });
        }
        return form;
    }

    async cleanup() {
        for (const id of this.temporarySites.splice(0)) await this.site('DELETE', `/sites/${id}`, undefined, { allow: [404] }).catch(() => {});
    }
}

// -----------------------------------------------------------------------------------------------------------------------
// Garden Studio's pages
// -----------------------------------------------------------------------------------------------------------------------
const section = (id, background, ...children) => ({ id, type: 'section', settings: { background, width: 'normal', padding: 'large' }, children });

export function homeDocument() {
    return {
        version: 1,
        blocks: [
            {
                id: 'home-hero', type: 'hero',
                settings: {
                    variant: 'centered', eyebrow: 'Garden design for small spaces',
                    title: 'A garden that suits the way you live',
                    text: 'Garden Studio plans, plants and looks after courtyards, balconies and back gardens, so every square metre is used with care.',
                    primaryLabel: 'Book a visit', primaryLink: { type: 'url', url: '/garden-studio/contact' },
                    secondaryLabel: 'About the studio', secondaryLink: { type: 'url', url: '/garden-studio/about' },
                },
            },
            section('home-services', 'surface', {
                id: 'home-features', type: 'features',
                settings: {
                    variant: 'grid', title: 'What we do', text: 'From a first sketch to the first spring bloom.', columns: '3',
                    items: [
                        { icon: 'home', title: 'Design', text: 'A plan drawn for your space, your light and your budget.' },
                        { icon: 'heart', title: 'Planting', text: 'Native, low-water plants chosen for every season.' },
                        { icon: 'clock', title: 'Seasonal care', text: 'A visit each season to prune, feed and tidy.' },
                    ],
                },
            }),
            { id: 'home-cta', type: 'cta', settings: { variant: 'centered', title: 'Tell us about your garden', text: 'Send a few lines and a photo. We answer within two working days.', primaryLabel: 'Contact us', primaryLink: { type: 'url', url: '/garden-studio/contact' } } },
        ],
    };
}

export function aboutDocument() {
    return {
        version: 1,
        blocks: [
            { id: 'about-title', type: 'heading', settings: { text: 'About Garden Studio', level: '2', align: 'left' } },
            { id: 'about-text', type: 'richText', settings: { body: 'Garden Studio is three people who like soil under their nails. We have designed more than two hundred small gardens, and we still visit most of them every spring.\n\nWe work with local nurseries and keep the plant lists short, so a garden stays easy to look after.', align: 'left', width: 'normal' } },
        ],
    };
}

export function contactDocument(formId) {
    return {
        version: 1,
        blocks: [
            { id: 'contact-title', type: 'heading', settings: { text: 'Contact', level: '2', align: 'left' } },
            { id: 'contact-text', type: 'richText', settings: { body: 'Tell us about your garden and when you would like a visit.', align: 'left', width: 'normal' } },
            ...(formId ? [{ id: 'contact-form', type: 'form', settings: { form: formId, title: 'Send us a message' } }] : []),
        ],
    };
}

export function gardenPages() {
    return [
        { title: 'Home', slug: '', document: homeDocument() },
        { title: 'About', slug: 'about', document: aboutDocument() },
        { title: 'Contact', slug: 'contact', document: contactDocument() },
    ];
}

/** A small PNG (a green gradient with a lighter circle) made without any image library. */
export function makePng(width, height) {
    const rows = [];
    for (let y = 0; y < height; y++) {
        const row = Buffer.alloc(1 + width * 3);
        for (let x = 0; x < width; x++) {
            const d = Math.hypot(x - width * 0.68, y - height * 0.38);
            const light = d < height * 0.16 ? 1 : 0;
            const t = y / height;
            row[1 + x * 3] = light ? 244 : Math.round(60 + 40 * t);
            row[2 + x * 3] = light ? 232 : Math.round(120 + 70 * (1 - t));
            row[3 + x * 3] = light ? 160 : Math.round(70 + 30 * t);
        }
        rows.push(row);
    }
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
