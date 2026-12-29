import { SECRETS_API } from '@qodalis/console-kit';
import { apiFetch } from './client';

/** The name the server gives the file (`Content-Disposition: attachment; filename="secrets-2026-12-28.qcli"`), if it sends one. */
export function filenameOf(disposition: string | null): string | undefined {
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition ?? '');
  if (!match) return undefined;
  try {
    const name = decodeURIComponent(match[1]).replace(/[\\/]/g, '_');
    return name || undefined;
  } catch {
    return undefined;
  }
}

/**
 * `POST /secrets/export`: the encrypted file exactly as the server sent it (text, `application/vnd.qcli.secrets`) and its name.
 * The passphrase goes in the body only.
 */
export async function exportSecretsFile(body: { paths?: string[]; passphrase: string; history: boolean }): Promise<{ file: string; filename: string; type: string }> {
  let disposition: string | null = null;
  let type = 'application/vnd.qcli.secrets';
  const file = await apiFetch<string>(`${SECRETS_API}/export`, {
    method: 'POST',
    body: JSON.stringify({ ...(body.paths ? { paths: body.paths } : {}), passphrase: body.passphrase, history: body.history }),
    raw: true,
    observe: res => {
      disposition = res.headers.get('Content-Disposition');
      type = (res.headers.get('Content-Type') ?? type).split(';')[0].trim() || type;
    },
  });
  return { file, filename: filenameOf(disposition) ?? `secrets-${new Date().toISOString().slice(0, 10)}.qcli`, type };
}
