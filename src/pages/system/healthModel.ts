import type { ServiceHealth } from '../../types';

const ORDER: Record<ServiceHealth['state'], number> = { failing: 0, unknown: 1, ok: 2 };

/** Failing first, then the ones without a report yet, then the working ones; by name within each. */
export const sortHealth = (entries: readonly ServiceHealth[]): ServiceHealth[] =>
  [...entries].sort((a, b) => (ORDER[a.state] ?? 1) - (ORDER[b.state] ?? 1) || a.name.localeCompare(b.name));
