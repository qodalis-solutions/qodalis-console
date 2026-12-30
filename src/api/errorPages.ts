import { apiFetch } from './client';
import { getConfigProvider, updateConfigSection } from './config';
import type { ConfigEntry, ConfigProvider } from '../types';

/** The settings of section `errorPages` of the `console` provider. */
export interface ErrorPageSettings {
  /** A customized page per setting key (`notFound`, `noAccess`, `serverError`, `maintenancePage`); null: the built-in page. */
  pages: Record<string, string | null>;
  maintenance: boolean;
  /** Whether the person may save (the provider says writable and the section mutable). */
  writable: boolean;
  /** The section's version, sent back with a change. */
  version: string | null;
}

/** The built-in page of one kind. */
export interface ErrorPageDefault {
  status: number;
  setting: string;
  html: string;
}

function textOf(entry: ConfigEntry | undefined): string | null {
  return typeof entry?.value === 'string' && entry.value.trim() ? entry.value : null;
}

/** Reads section `errorPages` of the `console` settings (`GET /api/v1/qd/config/console`). */
export async function getErrorPageSettings(): Promise<ErrorPageSettings> {
  const provider: ConfigProvider = await getConfigProvider('console');
  const section = provider.sections.find(s => s.id === 'errorPages');
  const entry = (key: string) => section?.entries.find(e => e.key === key);
  return {
    pages: Object.fromEntries(['notFound', 'noAccess', 'serverError', 'maintenancePage'].map(key => [key, textOf(entry(key))])),
    maintenance: entry('maintenance')?.value === true,
    writable: provider.writable && section?.mutable !== false,
    version: section?.version ?? null,
  };
}

/** Changes settings of section `errorPages`; a null value resets a page to the built-in one. Rejects like {@link updateConfigSection}. */
export function saveErrorPageSettings(changes: Record<string, string | boolean | null>, version: string | null) {
  return updateConfigSection('console', 'errorPages', changes, version);
}

/** The built-in pages in a language, tokens still in them (`GET /api/v1/qd/console/error-pages/defaults`). */
export async function getErrorPageDefaults(language: string): Promise<ErrorPageDefault[]> {
  const res = await apiFetch<{ items?: ErrorPageDefault[] }>(`/api/v1/qd/console/error-pages/defaults?language=${encodeURIComponent(language)}`);
  return Array.isArray(res?.items) ? res.items : [];
}

/** Told when maintenance or a page changed, so the shell's banner follows without waiting. */
export const ERROR_PAGES_CHANGED = 'qd:error-pages-changed';
