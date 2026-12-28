import type { KitApi } from '@qodalis/console-kit';
import { apiFetch } from './client';

const json = (body: unknown) => (body === undefined ? {} : { body: JSON.stringify(body) });

/** The Console's own API for the kit's connection, secret and choice inputs (the kit's `KitApi`, over the signed-in session). */
export const consoleKitApi: KitApi = {
  get: <T,>(path: string) => apiFetch<T>(path),
  post: <T,>(path: string, body?: unknown) => apiFetch<T>(path, { method: 'POST', ...json(body) }),
  put: <T,>(path: string, body?: unknown) => apiFetch<T>(path, { method: 'PUT', ...json(body) }),
  del: <T,>(path: string) => apiFetch<T>(path, { method: 'DELETE' }),
};
