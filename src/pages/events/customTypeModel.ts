import type { CustomEventType } from '../../api/events';

export const CUSTOM_TYPE = /^app:[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/;
export const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const FIELD_TYPES = ['string', 'number', 'boolean', 'object', 'array'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export type AudienceKind = 'internal' | 'authenticated' | 'permission';

export interface FieldRow { name: string; type: FieldType; description: string }


/** The field list of a stored type's schema (names, types and descriptions; anything else in the schema is not editable here). */
export function rowsOf(schema: CustomEventType['schema']): FieldRow[] {
  const props = (schema?.properties ?? {}) as Record<string, { type?: string; description?: string }>;
  return Object.entries(props).map(([name, p]) => ({ name, type: (FIELD_TYPES as readonly string[]).includes(p?.type ?? '') ? (p.type as FieldType) : 'string', description: p?.description ?? '' }));
}

/** The schema of a field list. */
export function schemaOf(rows: readonly FieldRow[]): CustomEventType['schema'] {
  return { type: 'object', properties: Object.fromEntries(rows.map(r => [r.name, { type: r.type, ...(r.description ? { description: r.description } : {}) }])) };
}

export const audienceKind = (a: CustomEventType['audience'] | undefined): AudienceKind => (a === 'internal' || a === 'authenticated' ? a : a ? 'permission' : 'internal');

