import type { StepCatalogEntry } from '../types';

const entry = (type: string, group: string, title: string, ports: string[], configSchema: Record<string, unknown> = { type: 'object', properties: {} }, extra: Partial<StepCatalogEntry> = {}): StepCatalogEntry => ({
  type, title, group, ports, configSchema, requiredPermissions: [], available: true, plugin: 'flows', ...extra,
});

/** The built-in step types (spec section 7) as `GET /flows/steps` answers them. */
export const CATALOG: StepCatalogEntry[] = [
  entry('trigger.manual', 'trigger', 'Manual', ['out'], { type: 'object', properties: { inputSchema: { type: 'object' } } }, { icon: '▶' }),
  entry('trigger.event', 'trigger', 'Event', ['out'], { type: 'object', required: ['event'], properties: { event: { type: 'string', format: 'event-type', title: 'Event' }, filter: { type: 'string', format: 'expression', title: 'Filter' } } }, { icon: '⚡' }),
  entry('trigger.schedule', 'trigger', 'Schedule', ['out'], { type: 'object', required: ['cron'], properties: { cron: { type: 'string', format: 'cron', title: 'Cron' }, timeZone: { type: 'string', format: 'time-zone', title: 'Time zone', default: 'UTC' } } }, { icon: '⏱' }),
  entry('control.if', 'control', 'If', ['true', 'false'], { type: 'object', required: ['condition'], properties: { condition: { type: 'string', format: 'expression', title: 'Condition' } } }, { icon: '⑂', outputSchema: { type: 'object', properties: { result: { type: 'boolean' } } } }),
  entry('control.switch', 'control', 'Switch', ['default'], { type: 'object', required: ['value', 'cases'], properties: { value: { type: 'string', format: 'expression', title: 'Value' }, cases: { type: 'array', items: { type: 'string' }, title: 'Cases' } } }, { icon: '⇶' }),
  entry('control.set', 'control', 'Set variables', ['out'], { type: 'object', required: ['values'], properties: { values: { type: 'object', title: 'Values' } } }, { icon: '＝' }),
  entry('control.wait', 'control', 'Wait', ['out'], { type: 'object', properties: { duration: { type: 'string', format: 'duration', title: 'Duration' }, until: { type: 'string', title: 'Until' } } }, { icon: '⏸' }),
  entry('control.end', 'control', 'End', [], { type: 'object', properties: { output: { type: 'object' } } }, { icon: '■' }),
  entry('control.fail', 'control', 'Fail', [], { type: 'object', required: ['message'], properties: { message: { type: 'string', title: 'Message' } } }, { icon: '✕' }),
  entry('action.command', 'action', 'Run a command', ['out'], { type: 'object', required: ['command'], properties: { command: { type: 'string', format: 'command', title: 'Command' } } }, { icon: '⌘', requiredPermissions: ['commands:execute'], outputSchema: { type: 'object', properties: { exitCode: { type: 'integer' }, text: { type: 'string' } } } }),
  entry('action.http', 'action', 'HTTP request', ['out'], { type: 'object', required: ['url'], properties: { method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], default: 'GET', title: 'Method' }, url: { type: 'string', title: 'Url' }, headers: { type: 'object', title: 'Headers' }, body: { type: 'string', format: 'multiline', title: 'Body' }, expectStatus: { type: 'array', items: { type: 'integer' }, title: 'Expected status' } } }, { icon: '🌐', requiredPermissions: ['http:request'], outputSchema: { type: 'object', properties: { status: { type: 'integer' }, body: { type: 'object' } } } }),
  entry('action.publishEvent', 'action', 'Publish an event', ['out'], { type: 'object', required: ['event'], properties: { event: { type: 'string', format: 'event-type', title: 'Event' }, data: { type: 'object', title: 'Data' } } }, { icon: '📣' }),
  entry('action.notify', 'action', 'Notify', ['out'], { type: 'object', required: ['title', 'message'], properties: { severity: { type: 'string', enum: ['info', 'warning', 'error'], default: 'info', title: 'Severity' }, title: { type: 'string', title: 'Title' }, message: { type: 'string', title: 'Message' } } }, { icon: '🔔' }),
];

/** A step a plugin adds (the page has no code for it). */
export const MESSAGING_SEND = entry('messaging.send', 'messaging', 'Send a message', ['out'], { type: 'object', required: ['channel', 'to'], properties: { channel: { type: 'string', title: 'Channel' }, to: { type: 'string', title: 'To' }, subject: { type: 'string', title: 'Subject' }, body: { type: 'string', format: 'multiline', title: 'Body' } } }, { icon: '✉', plugin: 'messaging', requiredPermissions: ['messaging:send'], outputSchema: { type: 'object', properties: { messageId: { type: 'string' } } } });

/** A step whose plugin is gone. */
/** A plugin step with `choices` in its schema and the `secrets` flag, as the Node server describes it. */
export const WITH_CHOICES = [
  entry('databases.query', 'Databases', 'Query a database', ['out', 'error'], { type: 'object', required: ['connection', 'sql'], properties: { connection: { type: 'string', title: 'Connection', choices: { provider: 'connections', params: { kind: 'sql' } } }, sql: { type: 'string', title: 'SQL' } } }, { plugin: 'databases', secrets: true }),
  entry('users.notify', 'People', 'Notify users', ['out'], { type: 'object', required: ['actors', 'title'], properties: { actors: { type: 'object', title: 'Actors' }, title: { type: 'string', title: 'Title' } } }, { plugin: 'users' }),
];
export const GONE_STEP = entry('legacy.thing', 'legacy', 'Legacy thing', ['out'], {}, { available: false, plugin: 'legacy' });

/** The step of the flows plugin that starts a job: its `job` setting has the schema format `job` (a list of the server's jobs). */
export const JOBS_TRIGGER = entry('jobs.trigger', 'action', 'Trigger a job', ['out'], { type: 'object', required: ['job'], properties: { job: { type: 'string', format: 'job', title: 'Job' }, params: { type: 'object', title: 'Parameters' } } }, { icon: '⏲', plugin: 'jobs' });

/** A custom action (spec 7a) as the catalog lists it: `custom.<name>`, its inputs as the settings, ports `out` and `error`. */
export const CUSTOM_ACTION = entry('custom.create_ticket', 'Help desk', 'Create a ticket', ['out', 'error'], {
  type: 'object',
  required: ['subject'],
  properties: {
    subject: { type: 'string', title: 'Subject' },
    priority: { type: 'string', enum: ['low', 'normal', 'high'], default: 'normal', title: 'Priority' },
  },
}, { icon: '🎫', plugin: 'flows', description: 'Opens a ticket in the help desk.' });

/** "Ask a person" (spec 7c): one port per outcome and `timeout` with `due`; the server's schema lists the settings the page draws itself. */
export const HUMAN_TASK = entry('human.task', 'People', 'Ask a person', ['approve', 'reject', 'timeout', 'error'], {
  type: 'object',
  required: ['title'],
  properties: {
    title: { type: 'string', format: 'template', title: 'Title' },
    description: { type: 'string', format: 'multiline', title: 'Description' },
    actors: { type: 'object', title: 'Actors' },
    form: { type: 'array', title: 'Form' },
    outcomes: { type: 'array', title: 'Outcomes' },
    due: { type: 'string', format: 'duration', title: 'Due' },
    remind: { type: 'string', format: 'duration', title: 'Remind' },
  },
}, { icon: '🙋', plugin: 'flows' });

const S = { type: 'string' } as const;
/** The built-in blocks of spec 7d, as the server's catalog describes them (English text; `human.task` is {@link HUMAN_TASK}). */
export const NEW_BLOCKS: StepCatalogEntry[] = [
  entry('trigger.webhook', 'trigger', 'Webhook', ['out'], { type: 'object', properties: { secret: { ...S, title: 'Secret' } } }),
  entry('control.loop', 'control', 'For each', ['each', 'done', 'error'], { type: 'object', required: ['items'], properties: { items: { ...S, format: 'expression', title: 'Items' }, as: { ...S, title: 'As' } } }),
  entry('control.waitForEvent', 'control', 'Wait for an event', ['out', 'timeout', 'error'], { type: 'object', required: ['event'], properties: { event: { ...S, format: 'event-type', title: 'Event' }, filter: { ...S, format: 'expression', title: 'Filter' }, timeout: { ...S, format: 'duration', title: 'Timeout' } } }),
  entry('control.subflow', 'control', 'Run a flow', ['out', 'error'], { type: 'object', required: ['flow'], properties: { flow: { ...S, title: 'Flow' }, input: { type: 'object', title: 'Input' }, wait: { type: 'boolean', default: true, title: 'Wait' } } }),
  entry('action.log', 'action', 'Write to the log', ['out'], { type: 'object', required: ['message'], properties: { level: { ...S, enum: ['info', 'debug', 'warning', 'error'], default: 'info', title: 'Level' }, message: { ...S, title: 'Message' }, data: { type: 'object', title: 'Data' } } }),
  entry('control.assert', 'control', 'Check', ['out', 'error'], { type: 'object', required: ['condition'], properties: { condition: { ...S, format: 'expression', title: 'Condition' }, message: { ...S, title: 'Message' } } }),
];

/** Blocks from plugins whose settings are choices from the plugin's list (spec 7d), with no `format` in the schema. */
export const PLUGIN_BLOCKS: StepCatalogEntry[] = [
  entry('reports.generate', 'Reports', 'Generate a report', ['out', 'error'], { type: 'object', required: ['report'], properties: { report: { ...S, title: 'Report' } } }),
  entry('databases.query', 'Databases', 'Query a database', ['out', 'error'], { type: 'object', required: ['connection', 'sql'], properties: { connection: { ...S, title: 'Connection' }, sql: { ...S, title: 'SQL' } } }),
  entry('docker.container', 'Docker', 'Start, stop or restart a container', ['out', 'error'], { type: 'object', required: ['container'], properties: { container: { ...S, title: 'Container' }, action: { ...S, enum: ['start', 'stop', 'restart'], title: 'Action' } } }),
];

const PROJECT = { type: 'string', title: 'Project', description: 'The key of the project (the flow must be a member of it)', format: 'task-project' };
const REF = { type: 'string', title: 'Task', description: 'The task, such as RB-42', format: 'task-ref' };
const DUE = { type: 'string', title: 'Due', description: 'A day (2026-12-30) or a word: today, tomorrow, a weekday, +3d, +2w', format: 'task-due' };
const TASK_OUT = { type: 'object', properties: { ref: { type: 'string' }, id: { type: 'string' }, title: { type: 'string' } } };
const tasksEntry = (type: string, title: string, ports: string[], configSchema: Record<string, unknown>, extra: Partial<StepCatalogEntry> = {}) =>
  entry(type, 'Tasks', title, ports, configSchema, { icon: '✅', plugin: 'tasks', requiredPermissions: ['tasks:use'], outputSchema: TASK_OUT, ...extra });

/** The steps and trigger the tasks plugin adds, as the Node server's catalog describes them (the config formats `task-*` are the Console's to draw). */
export const TASK_STEPS: StepCatalogEntry[] = [
  entry('trigger.task', 'trigger', 'Task', ['out'], {
    type: 'object',
    required: ['on', 'project'],
    properties: {
      on: { type: 'array', title: 'On', items: { type: 'string', enum: ['created', 'moved', 'commented'] }, description: 'created, moved (a status change) and commented (a comment was added)' },
      project: { ...PROJECT, description: 'The key of the project; the flow must be a member of it' },
      toStatus: { type: 'string', title: 'Moved to the status', description: 'For moved: a status name', format: 'task-status' },
      toCategory: { type: 'string', title: 'Or to the category', enum: ['todo', 'active', 'done'] },
    },
  }, { icon: '✅', plugin: 'tasks' }),
  tasksEntry('tasks.create', 'Create a task', ['out'], {
    type: 'object',
    required: ['project', 'title'],
    properties: {
      project: PROJECT,
      title: { type: 'string', title: 'Title', description: 'At most 300 characters; a template is rendered' },
      description: { type: 'string', title: 'Description' },
      status: { type: 'string', title: 'Status', description: 'The name of a status of the project', format: 'task-status' },
      priority: { type: 'string', title: 'Priority', enum: ['none', 'low', 'medium', 'high', 'urgent'] },
      assignees: { type: 'array', title: 'Assignees', items: { type: 'string' }, description: 'Names or ids of accounts that can see the project', format: 'task-people' },
      labels: { type: 'array', title: 'Labels', items: { type: 'string' }, description: 'Names of labels of the project', format: 'task-labels' },
      due: DUE,
      start: { ...DUE, title: 'Start' },
      parent: { ...REF, title: 'Parent task' },
    },
  }),
  tasksEntry('tasks.update', 'Update a task', ['out'], {
    type: 'object',
    required: ['ref'],
    properties: {
      ref: REF,
      title: { type: 'string', title: 'Title' },
      priority: { type: 'string', title: 'Priority', enum: ['none', 'low', 'medium', 'high', 'urgent'] },
      due: DUE,
      clearDue: { type: 'boolean', title: 'Clear the due day' },
      addAssignees: { type: 'array', title: 'Add assignees', items: { type: 'string' }, format: 'task-people' },
      addLabels: { type: 'array', title: 'Add labels', items: { type: 'string' }, format: 'task-labels' },
    },
  }),
  tasksEntry('tasks.move', 'Move a task', ['out'], { type: 'object', required: ['ref', 'status'], properties: { ref: REF, status: { type: 'string', title: 'Status', format: 'task-status' } } }),
  tasksEntry('tasks.comment', 'Comment on a task', ['out'], { type: 'object', required: ['ref', 'body'], properties: { ref: REF, body: { type: 'string', title: 'Comment' } } }),
  tasksEntry('tasks.wait', 'Wait for a task', ['out', 'timeout', 'deleted'], {
    type: 'object',
    required: ['ref'],
    properties: {
      ref: REF,
      status: { type: 'string', title: 'Until the status', format: 'task-status' },
      category: { type: 'string', title: 'Or until the category', enum: ['todo', 'active', 'done'], default: 'done' },
      timeout: { type: 'string', title: 'Give up after', format: 'duration' },
    },
  }),
];
