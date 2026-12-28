import { useEffect, useMemo } from 'react';
import { ConnectionDialog, useConsole, type ConnectionChoice, type ConnectionDialogThen } from '@qodalis/console-kit';
import { createManagedSource, type SourceType } from './api';
import { useI18n } from './i18n';
import { SourceFields, uniqueSourceName, useSourceForm, type SourceValues } from './SourceForm';

/** The fields of the "Data source" step, for the connection the dialog hands over. */
function SourceStepFields({ connection, taken, state }: {
  connection: ConnectionChoice;
  taken: ReadonlySet<string>;
  state: ReturnType<typeof useSourceForm>;
}) {
  const { t } = useI18n();
  const { form, fit, nameEdited } = state;
  // The connection decides the types that fit and suggests the name (until the person types one)
  useEffect(() => {
    form.setValues({ connection: connection.name, connectionType: connection.type, ...(nameEdited.current ? {} : { name: uniqueSourceName(connection.name, taken) }) });
    // `form` changes at every render; the connection decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection.name, connection.type]);
  return (
    <SourceFields
      form={form}
      fit={fit}
      editing={false}
      nameEdited={nameEdited}
      connectionSlot={(
        <p className="text-xs text-muted">
          <span className="text-subtle">{t('sources.connection')}: </span>
          <span className="font-mono text-heading break-all">{connection.name}</span> · {connection.type}
        </p>
      )}
    />
  );
}

/**
 * "Add data source": the Console's connection dialog with a last step of its own. The first step picks (or creates) the
 * connection the source reads, the last one, "Data source", has the source's fields; Create makes the source through the
 * admin API, then `onSaved` runs (the page reloads its sources and selects the new one) and the dialog closes.
 */
export function AddSourceDialog({ types, existing, onSaved, onClose }: {
  types: readonly SourceType[];
  /** The names of the sources there are, so the suggested name is free. */
  existing: readonly string[];
  /** Called with the new source's name before the dialog closes. */
  onSaved: (name: string) => void | Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { fetch } = useConsole();
  const taken = useMemo(() => new Set(existing), [existing]);
  const connectionTypes = useMemo(() => [...new Set(types.flatMap(type => type.connectionTypes))], [types]);
  const state = useSourceForm({ types, taken });
  const { form, fit, settings, typed, showRefusal } = state;

  const typeMissing = fit.length > 1 && form.values.type === '';
  const then: ConnectionDialogThen = {
    title: t('sources.stepSource'),
    render: connection => <SourceStepFields connection={connection} taken={taken} state={state} />,
    // The fields are for this connection once the step has read it
    isValid: connection => form.valid && form.values.connectionType === connection.type && form.values.connection === connection.name,
    invalidReason: () => (typeMissing ? t('sources.chooseType') : t('sources.fixFields')),
    isDirty: typed(),
    finishLabel: t('sources.create'),
    submit: async connection => {
      const v: SourceValues = form.values;
      const body = settings(v, connection.name);
      try {
        await createManagedSource(fetch, body);
      } catch (error) {
        // `connection` has no field here: a refusal about it is the dialog's message
        return showRefusal(error, ['connection']);
      }
      await onSaved(body.name);
    },
  };
  return <ConnectionDialog title={t('sources.addTitle')} types={connectionTypes} then={then} onSaved={() => {}} onClose={onClose} />;
}
