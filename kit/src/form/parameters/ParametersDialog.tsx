import { useMemo, useState, type ReactNode } from 'react';
import Modal from '../../components/Modal';
import { errorText } from '../../components/errorText';
import { useKitText } from '../../i18n/text';
import { BUTTON_CLASS, PRIMARY_BUTTON_CLASS } from '../styles';
import { SchemaForm, type SchemaFormVariable } from '../schema/SchemaForm';
import { applyParameterDefaults, parametersToSchema, validateParameterValues, type ParameterDef } from './parameters';

/**
 * The dialog that starts something with parameters (a flow, a job, an action test): the form drawn from the list, Start
 * disabled while a value is invalid. `onSubmit` gets the values with the defaults applied and may throw (its message
 * is shown, the dialog stays); the dialog does not close by itself.
 */
export function ParametersDialog({ title, params, submitLabel, cancelLabel, intro, initial, variables, onSubmit, onClose }: {
  title: ReactNode;
  params: readonly ParameterDef[];
  submitLabel: string;
  cancelLabel?: string;
  intro?: ReactNode;
  initial?: Record<string, unknown>;
  variables?: SchemaFormVariable[];
  onSubmit: (values: Record<string, unknown>) => Promise<unknown> | unknown;
  onClose: () => void;
}) {
  const { t } = useKitText();
  const schema = useMemo(() => parametersToSchema(params), [params]);
  const [values, setValues] = useState<Record<string, unknown>>(initial ?? {});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const errors = useMemo(() => validateParameterValues(params, values), [params, values]);
  const invalid = Object.keys(errors).length > 0;
  const submit = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await onSubmit(applyParameterDefaults(params, values));
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      actions={
        <>
          <button type="button" className={BUTTON_CLASS} onClick={onClose}>{cancelLabel ?? t('confirmCancel')}</button>
          <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={invalid || busy} onClick={() => void submit()}>{submitLabel}</button>
        </>
      }
    >
      <div className="space-y-3">
        {intro}
        <SchemaForm schema={schema} value={applyParameterDefaults(params, values)} errors={errors} variables={variables} onChange={setValues} />
        {failure && <p role="alert" className="text-xs text-error break-words">{failure}</p>}
      </div>
    </Modal>
  );
}
