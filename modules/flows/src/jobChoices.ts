import { registerSchemaChoices, type SchemaChoice, type SchemaChoiceLoader } from '@qodalis/console-kit';

/** The schema `format` of a step setting that holds a job's id (the `jobs.trigger` step's `job`). */
export const JOB_FORMAT = 'job';

interface JobRow { id: string; name?: string; title?: string; description?: string }

const choiceOf = (job: JobRow): SchemaChoice => ({ value: job.id, label: job.title || job.name || job.id, description: job.id });

/** The server's jobs (`GET /api/v1/qcli/jobs?page=1&size=50&q=`, the jobs plugin: absent, the loader throws and the field is plain text). */
export const loadJobChoices: SchemaChoiceLoader = async ({ q, api }) => {
  const params = new URLSearchParams({ page: '1', size: '50' });
  if (q.trim()) params.set('q', q.trim());
  const answer = await api.get<unknown>(`/api/v1/qcli/jobs?${params}`, { quiet: true });
  let rows: JobRow[];
  if (Array.isArray(answer)) {
    // A server that does not page answers every job: searched here
    const text = q.trim().toLowerCase();
    rows = (answer as JobRow[]).filter(j => !text || [j.id, j.name, j.title, j.description].some(v => v?.toLowerCase().includes(text)));
  } else {
    const items = (answer as { items?: unknown } | null)?.items;
    if (!Array.isArray(items)) throw new Error('Unexpected answer of the jobs list');
    rows = items as JobRow[];
  }
  return rows.slice(0, 50).map(choiceOf);
};

/** Makes the step settings of format `job` a list of the server's jobs (what the builder's settings panel shows). */
export const registerJobChoices = () => registerSchemaChoices(JOB_FORMAT, loadJobChoices);
