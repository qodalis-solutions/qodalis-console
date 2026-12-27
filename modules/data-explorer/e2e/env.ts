import { join } from 'node:path';

/** The server under test, from the environment (the defaults are generic values for a local demo server). */
export const BASE_URL = (process.env.E2E_BASE_URL ?? 'http://localhost:18147').replace(/\/$/, '');
export const USER = process.env.E2E_USER ?? 'root';
export const PASSWORD = process.env.E2E_PASSWORD ?? 'admin';
export const PAGE_PATH = '/qcli/admin/x/data-explorer';
export const STATE_FILE = process.env.E2E_STATE ?? 'e2e-state.json';
/** Where the screenshots of the main states are written. */
export const SHOTS_DIR = process.env.E2E_SHOTS ?? join(__dirname, 'shots');
/** Every object a spec creates starts with this and is removed again. */
export const PREFIX = 'it_e2e_';
