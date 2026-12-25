import { useMemo, useState } from 'react';
import { SchemaForm, validateAgainstSchema, type JsonSchemaSubset } from '@qodalis/console-kit';
import Modal from '../../components/Modal';
import { errorParts, publishEvent, type EventCatalogItem } from '../../api/events';
import { useI18n } from '../../i18n';
import { NO_DELAY, readDelay, refusalText, type DelayInput, type DelayMode, type DelayUnit } from './queues/model';

/** The JSON Schema type of a sample value (text when there is none). */
function kindOf(value: unknown): 'string' | 'number' | 'boolean' | 'object' | 'array' {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (Array.isArray(value)) return 'array';
  return value && typeof value === 'object' ? 'object' : 'string';
}

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50';

/** "Publish a test event": a form built from the type's schema (a JSON text when it has none); Publish is off while the data is invalid. */
export default function PublishDialog({ item, onClose, onPublished }: { item: EventCatalogItem; onClose: () => void; onPublished: (info?: { scheduledFor?: string }) => void }) {
  const { t, formatDate } = useI18n();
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
  const [delayInput, setDelayInput] = useState<DelayInput>(NO_DELAY);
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
  const later = readDelay(delayInput);
  const invalid = (schema ? Object.keys(errors).length > 0 : parsed === null) || !!later.error;

  const publish = async () => {
    setBusy(true);
    setError(null);
    try {
      const sent = await publishEvent(item.type, schema ? value : parsed ?? {}, later.delay);
      onPublished(later.delay ? { scheduledFor: sent?.notBefore ?? later.when?.toISOString() } : undefined);
    } catch (err) {
      const { code } = errorParts(err);
      setError(code === 'reserved_event_type' ? t('eventsAdmin.publishReserved') : refusalText(err, t as never));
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
        <fieldset className="space-y-2 rounded-lg border border-border p-3">
          <legend className="px-1 text-xs font-medium text-heading">{t('eventsQueues.deliverLater')}</legend>
          <div role="radiogroup" aria-label={t('eventsQueues.deliverLater')} className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text">
            {(['now', 'after', 'at'] as DelayMode[]).map(mode => (
              <label key={mode} className="inline-flex items-center gap-1.5">
                <input type="radio" name="deliver-mode" checked={delayInput.mode === mode} onChange={() => setDelayInput({ ...delayInput, mode })} />
                {t(mode === 'now' ? 'eventsQueues.deliverNow' : mode === 'after' ? 'eventsQueues.deliverAfter' : 'eventsQueues.deliverAt')}
              </label>
            ))}
          </div>
          {delayInput.mode === 'after' && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="space-y-1"><span className="block text-xs text-muted">{t('eventsQueues.delayAmount')}</span>
                <input type="number" min={0} step="any" inputMode="decimal" value={delayInput.amount} onChange={e => setDelayInput({ ...delayInput, amount: e.target.value })} aria-invalid={!!later.error} className="w-28 text-xs bg-field border border-field-border text-text rounded px-2 py-1.5 focus:outline-none focus:border-primary" />
              </label>
              <label className="space-y-1"><span className="block text-xs text-muted">{t('eventsQueues.delayUnit')}</span>
                <select value={delayInput.unit} onChange={e => setDelayInput({ ...delayInput, unit: e.target.value as DelayUnit })} className="text-xs bg-field border border-field-border text-text rounded px-2 py-1.5 focus:outline-none focus:border-primary">
                  <option value="seconds">{t('eventsQueues.unitSeconds')}</option>
                  <option value="minutes">{t('eventsQueues.unitMinutes')}</option>
                  <option value="hours">{t('eventsQueues.unitHours')}</option>
                </select>
              </label>
            </div>
          )}
          {delayInput.mode === 'at' && (
            <label className="block space-y-1"><span className="block text-xs text-muted">{t('eventsQueues.delayAtLabel')}</span>
              <input type="datetime-local" value={delayInput.at} onChange={e => setDelayInput({ ...delayInput, at: e.target.value })} aria-invalid={!!later.error} className="text-xs bg-field border border-field-border text-text rounded px-2 py-1.5 focus:outline-none focus:border-primary" />
            </label>
          )}
          {later.error && <p role="alert" className="text-[11px] text-error">{t(`eventsQueues.${later.error}`)}</p>}
          {later.when && <p className="text-[11px] text-muted">{t('eventsQueues.delayPreview', { when: formatDate(later.when, { dateStyle: 'medium', timeStyle: 'medium' }) })}</p>}
        </fieldset>
        {error && <p role="alert" className="text-xs text-error">{error}</p>}
      </div>
    </Modal>
  );
}
