import { useMemo, useState } from 'react';
import { ApiError } from '../../api/client';
import Modal from '../../components/Modal';
import { createCustomType, updateCustomType, type CustomEventType } from '../../api/events';
import { useI18n } from '../../i18n';

export const CUSTOM_TYPE = /^app:[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/;
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FIELD_TYPES = ['string', 'number', 'boolean', 'object', 'array'] as const;
type FieldType = (typeof FIELD_TYPES)[number];
type AudienceKind = 'internal' | 'authenticated' | 'permission';

interface FieldRow { name: string; type: FieldType; description: string }

const INPUT = 'w-full text-sm bg-field border border-field-border text-text rounded px-2 py-1.5 focus:outline-none focus:border-primary';
const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50';

/** The field list of a stored type's schema (names, types and descriptions; anything else in the schema is not editable here). */
export function rowsOf(schema: CustomEventType['schema']): FieldRow[] {
  const props = (schema?.properties ?? {}) as Record<string, { type?: string; description?: string }>;
  return Object.entries(props).map(([name, p]) => ({ name, type: (FIELD_TYPES as readonly string[]).includes(p?.type ?? '') ? (p.type as FieldType) : 'string', description: p?.description ?? '' }));
}

/** The schema of a field list. */
export function schemaOf(rows: readonly FieldRow[]): CustomEventType['schema'] {
  return { type: 'object', properties: Object.fromEntries(rows.map(r => [r.name, { type: r.type, ...(r.description ? { description: r.description } : {}) }])) };
}

const audienceKind = (a: CustomEventType['audience'] | undefined): AudienceKind => (a === 'internal' || a === 'authenticated' ? a : a ? 'permission' : 'internal');

/** Creates or edits a custom event type: name, description, who may see it and the list of data fields; Save is off while the form is invalid. */
export default function CustomTypeDialog({ existing, onClose, onSaved }: { existing?: CustomEventType; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [type, setType] = useState(existing?.type ?? 'app:');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [kind, setKind] = useState<AudienceKind>(audienceKind(existing?.audience));
  const [permission, setPermission] = useState(typeof existing?.audience === 'object' ? existing.audience.permission : '');
  const [rows, setRows] = useState<FieldRow[]>(rowsOf(existing?.schema));
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const errors = useMemo(() => {
    const out: Record<string, string> = {};
    if (!existing && !CUSTOM_TYPE.test(type)) out.type = t('eventsAdmin.typeInvalid');
    if (!description.trim()) out.description = t('eventsAdmin.required');
    if (kind === 'permission' && !permission.trim()) out.permission = t('eventsAdmin.required');
    const seen = new Set<string>();
    rows.forEach((r, i) => {
      if (!FIELD_NAME.test(r.name)) out[`field.${i}`] = t('eventsAdmin.fieldInvalid');
      else if (seen.has(r.name)) out[`field.${i}`] = t('eventsAdmin.fieldTaken');
      seen.add(r.name);
    });
    return out;
  }, [existing, type, description, kind, permission, rows, t]);
  const invalid = Object.keys(errors).length > 0;
  const setRow = (i: number, patch: Partial<FieldRow>) => setRows(list => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const save = async () => {
    setBusy(true);
    setServerError(null);
    const definition: CustomEventType = {
      type: existing?.type ?? type,
      description: description.trim(),
      audience: kind === 'permission' ? { permission: permission.trim() } : kind,
      schema: schemaOf(rows),
      ...(existing?.sample !== undefined ? { sample: existing.sample } : {}),
    };
    try {
      if (existing) await updateCustomType(definition);
      else await createCustomType(definition);
      onSaved();
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      setServerError(status === 409 ? t('eventsAdmin.typeTaken') : err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={existing ? t('eventsAdmin.editType', { type: existing.type }) : t('eventsAdmin.newType')}
      size="lg"
      actions={<><button type="button" className={BUTTON} onClick={onClose}>{t('eventsAdmin.cancel')}</button><button type="button" className={`${BUTTON} bg-primary text-on-primary hover:bg-primary-hover`} disabled={invalid || busy} onClick={() => void save()}>{t('eventsAdmin.save')}</button></>}
    >
      <div className="space-y-4 text-sm">
        <label className="block space-y-1">
          <span className="text-xs text-muted">{t('eventsAdmin.typeName')}</span>
          <input type="text" aria-label={t('eventsAdmin.typeName')} value={type} disabled={!!existing} spellCheck={false} onChange={e => setType(e.target.value)} aria-invalid={!!errors.type} className={`${INPUT} font-mono`} />
          <span className="block text-[11px] text-subtle">{errors.type ?? t('eventsAdmin.typeHint')}</span>
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-muted">{t('eventsAdmin.colDescription')}</span>
          <input type="text" aria-label={t('eventsAdmin.colDescription')} value={description} onChange={e => setDescription(e.target.value)} aria-invalid={!!errors.description} className={INPUT} />
          {errors.description && <span role="alert" className="block text-[11px] text-error">{errors.description}</span>}
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs text-muted">{t('eventsAdmin.audienceChoice')}</span>
            <select value={kind} onChange={e => setKind(e.target.value as AudienceKind)} className={INPUT}>
              <option value="internal">{t('eventsAdmin.audienceInternal')}</option>
              <option value="authenticated">{t('eventsAdmin.audienceAuthenticated')}</option>
              <option value="permission">{t('eventsAdmin.audienceChoicePermission')}</option>
            </select>
          </label>
          {kind === 'permission' && (
            <label className="block space-y-1">
              <span className="text-xs text-muted">{t('eventsAdmin.permission')}</span>
              <input type="text" aria-label={t('eventsAdmin.permission')} value={permission} onChange={e => setPermission(e.target.value)} aria-invalid={!!errors.permission} spellCheck={false} className={`${INPUT} font-mono`} />
              {errors.permission && <span role="alert" className="block text-[11px] text-error">{errors.permission}</span>}
            </label>
          )}
        </div>
        <fieldset className="space-y-2">
          <legend className="text-xs text-muted">{t('eventsAdmin.fields')}</legend>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_8rem_1.5fr_auto] items-start gap-2">
              <div>
                <input type="text" aria-label={t('eventsAdmin.fieldName', { n: i + 1 })} value={r.name} spellCheck={false} onChange={e => setRow(i, { name: e.target.value })} aria-invalid={!!errors[`field.${i}`]} className={`${INPUT} font-mono`} />
                {errors[`field.${i}`] && <span role="alert" className="block text-[11px] text-error">{errors[`field.${i}`]}</span>}
              </div>
              <select aria-label={t('eventsAdmin.fieldType', { n: i + 1 })} value={r.type} onChange={e => setRow(i, { type: e.target.value as FieldType })} className={INPUT}>
                {FIELD_TYPES.map(ft => <option key={ft} value={ft}>{t(`eventsAdmin.type_${ft}`)}</option>)}
              </select>
              <input type="text" aria-label={t('eventsAdmin.fieldDescription', { n: i + 1 })} value={r.description} onChange={e => setRow(i, { description: e.target.value })} className={INPUT} />
              <button type="button" className={BUTTON} aria-label={t('eventsAdmin.fieldRemove', { n: i + 1 })} onClick={() => setRows(list => list.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
          <button type="button" className={BUTTON} onClick={() => setRows(list => [...list, { name: '', type: 'string', description: '' }])}>{t('eventsAdmin.fieldAdd')}</button>
        </fieldset>
        {serverError && <p role="alert" className="text-xs text-error">{serverError}</p>}
      </div>
    </Modal>
  );
}
