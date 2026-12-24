import { registerSchemaChoices, type SchemaChoiceLoader } from '@qodalis/console-kit';

/** The schema `format` of a step setting that holds a job's id (the `jobs.trigger` step's `job`). */
export const JOB_FORMAT = 'job';

interface JobRow { id: string; name?: string; title?: string; description?: string }

/** The server's jobs by id, searched by the server (`GET /api/v1/qcli/jobs?page=1&size=50&q=`), for the settings of format `job`. */
export const loadJobChoices: SchemaChoiceLoader = async ({ q, api }) => {
  const params = new URLSearchParams({ page: '1', size: '50' });
  if (q.trim()) params.set('q', q.trim());
  const answer = await api.get<unknown>(`/api/v1/qcli/jobs?${params}`, { quiet: true });
  const text = q.trim().toLowerCase();
  const rows = Array.isArray(answer)
    ? (answer as JobRow[]).filter(j => !text || [j.id, j.name, j.title, j.description].some(v => v?.toLowerCase().includes(text)))
    : (answer as { items?: JobRow[] } | null)?.items;
  if (!Array.isArray(rows)) throw new Error('Unexpected answer of the jobs list');
  return rows.slice(0, 50).map(j => ({ value: j.id, label: j.title || j.name || j.id, description: j.id }));
};

export const registerJobChoices = () => registerSchemaChoices(JOB_FORMAT, loadJobChoices);
