import type { MessageKey } from './i18n';

/** What the site plugin gives the flows plugin: the `scope.plugin` of a flow that belongs to a site, and the events a site publishes. */
export const SCOPE_PLUGIN = 'site';
export const FORM_SUBMITTED = 'site:form-submitted';
export const SITE_PUBLISHED = 'site:published';
export const SUBMISSION_STATUS_CHANGED = 'site:submission-status-changed';
export const PAGE_NOT_FOUND = 'site:page-not-found';
export const PUBLISH_FAILED = 'site:publish-failed';

/** A flow of a site as `GET /api/v1/qd/flows?scope=site:<id>` lists it. */
export interface SiteFlow {
  id: string;
  name: string;
  title?: string;
  description?: string;
  enabled: boolean;
  /** 0 or absent: never published (a draft only; it cannot be enabled before it is published). */
  publishedVersion?: number;
  hasDraftChanges?: boolean;
  trigger?: { type: string; event?: string; filter?: string; cron?: string; timeZone?: string };
  scope?: { plugin: string; id: string } | null;
  /** A file or code sets `enabled`: the switch is not offered (409 `code_flow`). */
  origin?: string;
  lastRun?: { id: string; status: string; startedAt?: string } | null;
}

/** One entry of `GET /api/v1/qd/flows/steps` (only what the starters need). */
export interface StepEntry {
  type: string;
  available?: boolean;
}

/** The text of the trigger of a flow in plain words (a message key with its values), for the list. */
export function triggerWords(trigger: SiteFlow['trigger']): { key: MessageKey; params?: Record<string, string> } {
  if (!trigger) return { key: 'site.flows.trigger.unknown' };
  if (trigger.type === 'event') {
    switch (trigger.event) {
      case FORM_SUBMITTED: return { key: 'site.flows.trigger.formSubmitted' };
      case SITE_PUBLISHED: return { key: 'site.flows.trigger.published' };
      case SUBMISSION_STATUS_CHANGED: return { key: 'site.flows.trigger.submissionStatus' };
      case PAGE_NOT_FOUND: return { key: 'site.flows.trigger.pageNotFound' };
      case PUBLISH_FAILED: return { key: 'site.flows.trigger.publishFailed' };
      case 'site:page-saved': return { key: 'site.flows.trigger.pageSaved' };
      case 'site:page-published': return { key: 'site.flows.trigger.pagePublished' };
      case 'site:theme-applied': return { key: 'site.flows.trigger.themeApplied' };
      case 'site:address-changed': return { key: 'site.flows.trigger.addressChanged' };
      default: return { key: 'site.flows.trigger.event', params: { event: trigger.event ?? '' } };
    }
  }
  if (trigger.type === 'schedule') return { key: 'site.flows.trigger.schedule', params: { cron: trigger.cron ?? '' } };
  if (trigger.type === 'webhook') return { key: 'site.flows.trigger.webhook' };
  if (trigger.type === 'manual') return { key: 'site.flows.trigger.manual' };
  return { key: 'site.flows.trigger.unknown' };
}

/**
 * Whether a flow reacts to the submissions of one form: it listens to `site:form-submitted` and its filter is not about another form
 * (no `data.formId` in it: every form of the site; or this form's id).
 */
export function reactsToForm(flow: SiteFlow, formId: string): boolean {
  if (flow.trigger?.type !== 'event' || flow.trigger.event !== FORM_SUBMITTED) return false;
  const filter = flow.trigger.filter ?? '';
  return !/data\.formId\b/.test(filter) || filter.includes(`'${formId}'`) || filter.includes(`"${formId}"`);
}

/** The state of a run as the badge shows it: its tone and the message key. */
export function runState(status: string | undefined): { tone: 'success' | 'warning' | 'error' | 'neutral' | 'info'; key: MessageKey } {
  switch (status) {
    case 'completed': return { tone: 'success', key: 'site.flows.run.completed' };
    case 'failed': return { tone: 'error', key: 'site.flows.run.failed' };
    case 'timed_out': return { tone: 'error', key: 'site.flows.run.timedOut' };
    case 'cancelled': return { tone: 'neutral', key: 'site.flows.run.cancelled' };
    case 'queued': return { tone: 'info', key: 'site.flows.run.queued' };
    case 'running': return { tone: 'info', key: 'site.flows.run.running' };
    case 'waiting': return { tone: 'warning', key: 'site.flows.run.waiting' };
    default: return { tone: 'neutral', key: 'site.flows.run.unknown' };
  }
}

/** Where the flows module edits a flow (`/x/flows/<id>/edit`), keeping the Console's own prefix like the Files link does. */
export function flowEditorLink(pathname: string, id: string): string {
  const at = pathname.indexOf('/x/');
  const prefix = at >= 0 ? pathname.slice(0, at) : '';
  return `${prefix}/x/flows/${encodeURIComponent(id)}/edit`;
}

/** The address of a flow inside the Console shell, for `navigate` (the extension context resolves `/x/<id>/...`). */
export const flowEditorPath = (id: string) => `/x/flows/${encodeURIComponent(id)}/edit`;

/** Goes to an address of another page of the Console (the flows module) as a link would: the history entry, then the router follows. */
export function goTo(href: string) {
  window.history.pushState(null, '', href);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

// ---- starters

export type StarterId = 'formEmail' | 'nightlyPublish' | 'markRead' | 'publishedWebhook' | 'approvedEmail' | 'notFoundEmail' | 'publishFailedEmail';

/** What a starter is built for: the site, and the form when it is added from a form. */
export interface StarterTarget {
  siteId: string;
  siteName: string;
  form?: { id: string; name: string };
}

export interface FlowDefinitionBody {
  schema: 1;
  nodes: Array<{ id: string; type: string; config: Record<string, unknown> }>;
  edges: Array<{ id: string; from: string; to: string; port: string }>;
  permissions: string[];
  scope: { plugin: string; id: string };
}

export interface Starter {
  id: StarterId;
  /** The step types the flows plugin must have (and offer) for the starter to be built from steps that exist. */
  requires: readonly string[];
  /** The part of the name of the flow made from it (`site-<slug>-xxxx`). */
  slug: string;
  build(target: StarterTarget): FlowDefinitionBody;
}

/** A site id or form id in an expression string: refused when it holds a quote or a backslash (ids the server makes never do). */
const quoted = (value: string): string => `'${value.replace(/['\\]/g, '')}'`;

/** The filter of an event trigger: this site, and this form when given. */
export function eventFilter(target: StarterTarget, withForm: boolean): string {
  const site = `data.siteId == ${quoted(target.siteId)}`;
  return withForm && target.form ? `${site} && data.formId == ${quoted(target.form.id)}` : site;
}

const chain = (...ids: string[]): FlowDefinitionBody['edges'] => ids.slice(1).map((to, i) => ({ id: `e${i + 1}`, from: ids[i], to, port: 'out' }));
const scoped = (siteId: string) => ({ plugin: SCOPE_PLUGIN, id: siteId });

export const STARTERS: readonly Starter[] = [
  {
    id: 'formEmail',
    requires: ['trigger.event', 'messaging.send'],
    slug: 'email-on-submit',
    build: target => ({
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.event', config: { event: FORM_SUBMITTED, filter: eventFilter(target, true) } },
        {
          id: 'email_me',
          type: 'messaging.send',
          config: {
            channel: 'email',
            to: '',
            subject: 'New message from {{ trigger.data.formName }} on {{ trigger.data.siteName }}',
            body: 'Someone filled in {{ trigger.data.formName }} on {{ trigger.data.siteName }} (page {{ trigger.data.pagePath }}). Open the site in the Console, Forms, to read it.',
          },
        },
        { id: 'done', type: 'control.end', config: {} },
      ],
      edges: chain('trigger', 'email_me', 'done'),
      permissions: ['messaging:send'],
      scope: scoped(target.siteId),
    }),
  },
  {
    id: 'nightlyPublish',
    requires: ['trigger.schedule', 'site.publish'],
    slug: 'publish-nightly',
    build: target => ({
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.schedule', config: { cron: '0 2 * * *' } },
        { id: 'publish', type: 'site.publish', config: { site: target.siteId, note: 'Published every night' } },
        { id: 'done', type: 'control.end', config: {} },
      ],
      edges: chain('trigger', 'publish', 'done'),
      permissions: ['site:publish'],
      scope: scoped(target.siteId),
    }),
  },
  {
    id: 'markRead',
    requires: ['trigger.event', 'control.wait', 'site.submission.mark'],
    slug: 'mark-submissions-read',
    build: target => ({
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.event', config: { event: FORM_SUBMITTED, filter: eventFilter(target, false) } },
        { id: 'wait_a_week', type: 'control.wait', config: { duration: '7d' } },
        { id: 'mark', type: 'site.submission.mark', config: { submission: '{{ trigger.data.submissionId }}', status: 'read' } },
        { id: 'done', type: 'control.end', config: {} },
      ],
      edges: chain('trigger', 'wait_a_week', 'mark', 'done'),
      permissions: ['site:forms'],
      scope: scoped(target.siteId),
    }),
  },
  {
    id: 'publishedWebhook',
    requires: ['trigger.event', 'action.http'],
    slug: 'tell-webhook-on-publish',
    build: target => ({
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.event', config: { event: SITE_PUBLISHED, filter: eventFilter(target, false) } },
        {
          id: 'call_webhook',
          type: 'action.http',
          config: { method: 'POST', url: '', body: { site: '{{ trigger.data.siteName }}', event: 'published', version: '{{ trigger.data.number }}' } },
        },
        { id: 'done', type: 'control.end', config: {} },
      ],
      edges: chain('trigger', 'call_webhook', 'done'),
      permissions: ['http:request'],
      scope: scoped(target.siteId),
    }),
  },
  {
    id: 'approvedEmail',
    requires: ['trigger.event', 'messaging.send'],
    slug: 'email-on-approved',
    build: target => ({
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.event', config: { event: SUBMISSION_STATUS_CHANGED, filter: `${eventFilter(target, true)} && data.status == 'approved'` } },
        {
          id: 'email_me',
          type: 'messaging.send',
          config: {
            channel: 'email',
            to: '',
            subject: 'An entry was approved on {{ trigger.data.siteName }}',
            body: 'An entry of {{ trigger.data.formName }} on {{ trigger.data.siteName }} was approved and now shows on the site.',
          },
        },
        { id: 'done', type: 'control.end', config: {} },
      ],
      edges: chain('trigger', 'email_me', 'done'),
      permissions: ['messaging:send'],
      scope: scoped(target.siteId),
    }),
  },
  {
    id: 'notFoundEmail',
    requires: ['trigger.event', 'messaging.send'],
    slug: 'email-on-not-found',
    build: target => ({
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.event', config: { event: PAGE_NOT_FOUND, filter: eventFilter(target, false) } },
        {
          id: 'email_me',
          type: 'messaging.send',
          config: {
            channel: 'email',
            to: '',
            subject: 'A visitor found no page on {{ trigger.data.siteName }}',
            body: 'The address {{ trigger.data.path }} does not exist on {{ trigger.data.siteName }} (the visitor came from {{ trigger.data.referrer }}). Add the page or a redirect.',
          },
        },
        { id: 'done', type: 'control.end', config: {} },
      ],
      edges: chain('trigger', 'email_me', 'done'),
      permissions: ['messaging:send'],
      scope: scoped(target.siteId),
    }),
  },
  {
    id: 'publishFailedEmail',
    requires: ['trigger.event', 'messaging.send'],
    slug: 'email-on-publish-failed',
    build: target => ({
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.event', config: { event: PUBLISH_FAILED, filter: eventFilter(target, false) } },
        {
          id: 'email_me',
          type: 'messaging.send',
          config: {
            channel: 'email',
            to: '',
            subject: 'Publishing {{ trigger.data.siteName }} failed',
            body: 'Publishing {{ trigger.data.siteName }} failed: {{ trigger.data.error }} ({{ trigger.data.code }}). The live site is unchanged.',
          },
        },
        { id: 'done', type: 'control.end', config: {} },
      ],
      edges: chain('trigger', 'email_me', 'done'),
      permissions: ['messaging:send'],
      scope: scoped(target.siteId),
    }),
  },
];

/** The event each event recipe of the server is about (when the recipe does not say). */
export const EVENT_RECIPE_EVENTS: Record<string, string> = { 'entry-approved': SUBMISSION_STATUS_CHANGED, 'page-not-found': PAGE_NOT_FOUND, 'publish-failed': PUBLISH_FAILED };

/** The event a starter listens to (its trigger's), or '' for a starter that has none. */
export function starterEvent(starter: Starter, target: StarterTarget): string {
  const trigger = starter.build(target).nodes[0];
  return trigger?.type === 'trigger.event' ? String(trigger.config.event ?? '') : '';
}

/** The blank flow: one manual trigger, scoped to the site. */
export function blankDefinition(siteId: string): FlowDefinitionBody {
  return { schema: 1, nodes: [{ id: 'trigger', type: 'trigger.manual', config: {} }], edges: [], permissions: [], scope: scoped(siteId) };
}

/** Whether every step type of a starter is in the catalogue and offered (`available` is not false). */
export function starterAvailable(starter: Starter, steps: readonly StepEntry[]): boolean {
  return starter.requires.every(type => steps.some(s => s.type === type && s.available !== false));
}

/** The step types a starter needs that the catalogue lacks (for the hint on a starter that is left out). */
export function missingSteps(starter: Starter, steps: readonly StepEntry[]): string[] {
  return starter.requires.filter(type => !steps.some(s => s.type === type && s.available !== false));
}

/** A flow name (`^[a-z][a-z0-9-]{0,59}$`): the starter's slug and a short random suffix, so a second flow of the same kind does not clash. */
export function flowName(slug: string, random: () => number = Math.random): string {
  const suffix = Array.from({ length: 4 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(random() * 36)]).join('');
  return `site-${slug}-${suffix}`.slice(0, 60);
}
