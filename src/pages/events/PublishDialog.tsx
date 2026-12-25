import { useMemo, useState } from 'react';
import { SchemaForm, validateAgainstSchema, type JsonSchemaSubset } from '@qodalis/console-kit';
import { ApiError } from '../../api/client';
import Modal from '../../components/Modal';
import { publishEvent, type EventCatalogItem } from '../../api/events';
import { useI18n } from '../../i18n';

/** The JSON Schema type of a sample value (text when there is none). */
function kindOf(value: unknown): 'string' | 'number' | 'boolean' | 'object' | 'array' {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (Array.isArray(value)) return 'array';
  return value && typeof value === 'object' ? 'object' : 'string';
}

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50';

/** "Publish a test event": a form built from the type's schema (a JSON text when it has none); Publish is off while the data is invalid. */
export default function PublishDialog({ item, onClose, onPublished }: { item: EventCatalogItem; onClose: () => void; onPublished: () => void }) {
  const { t } = useI18n();
  const schema = useMemo<JsonSchemaSubset | null>(() => {
    const s = item.schema;
    if (!s || !s.properties || Object.keys(s.properties).length === 0) return null;
    // A server that knows only the names of the fields sends `{}` for each: the sample says what they hold
    const sample = item.sample && typeof item.sample === 'object' ? (item.sample as Record<string, unknown>) : {};
    const properties = Object.fromEntries(Object.entries(s.properties).map(([name, p]) => [name, p.type ? p : { ...p, type: kindOf(sample[name]) }]));
    return { ...s, type: 'object', properties } as JsonSchemaSubset;
  }, [item.schema, item.sample]);
  const [value, setValue] = useState<Record<string, unknown>>(() => (item.sample && typeof item.sample === 'object' && !Array.isArray(item.sample) ? (item.sample as Record<string, unknown>) : {}));
  const [text, setText] = useState(() => JSON.stringify(item.sample ?? {}, null, 2));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  let parsed: Record<string, unknown> | null = null;
  if (!schema) {
    try {
      const v = JSON.parse(text || '{}') as unknown;
      parsed = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    } catch { parsed = null; }
  }
  const errors = schema ? validateAgainstSchema(schema, value) : {};
  const invalid = schema ? Object.keys(errors).length > 0 : parsed === null;

  const publish = async () => {
    setBusy(true);
    setError(null);
    try {
      await publishEvent(item.type, schema ? value : parsed ?? {});
      onPublished();
    } catch (err) {
      let message = err instanceof Error ? err.message : String(err);
      try {
        const body = JSON.parse(err instanceof ApiError ? err.body : '{}') as { error?: string; message?: string };
        if (body.error === 'reserved_event_type') message = t('eventsAdmin.publishReserved');
        else if (body.message) message = body.message;
      } catch { /* the text as it came */ }
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('eventsAdmin.publishTitle', { type: item.type })}
      size="lg"
      actions={<><button type="button" className={BUTTON} onClick={onClose}>{t('eventsAdmin.cancel')}</button><button type="button" className={`${BUTTON} bg-primary text-on-primary hover:bg-primary-hover`} disabled={invalid || busy} onClick={() => void publish()}>{t('eventsAdmin.publish')}</button></>}
    >
      <div className="space-y-3 text-sm">
        {schema ? (
          <SchemaForm schema={schema} value={value} errors={touched ? errors : {}} onChange={v => { setTouched(true); setValue(v); }} />
        ) : (
          <label className="block space-y-1">
            <span className="text-xs text-muted">{t('eventsAdmin.publishData')}</span>
            <textarea rows={8} spellCheck={false} value={text} onChange={e => { setTouched(true); setText(e.target.value); }} aria-invalid={invalid} className="w-full text-xs font-mono bg-field border border-field-border text-text rounded px-2 py-1.5 focus:outline-none focus:border-primary" />
            {invalid && <span role="alert" className="block text-[11px] text-error">{t('eventsAdmin.publishInvalid')}</span>}
          </label>
        )}
        {error && <p role="alert" className="text-xs text-error">{error}</p>}
      </div>
    </Modal>
  );
}
