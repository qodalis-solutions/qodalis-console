import { useMemo, useState } from 'react';
import { FormDialog, FormField, INPUT_CLASS, required, rotateSecret, useForm } from '@qodalis/console-kit';
import type { FormRules, GenerateOptions, Rule, SecretSummary } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useI18n } from '../../../i18n';
import { DEFAULT_GENERATE, GeneratorOptions } from './Generator';
import { vaultError } from './vaultError';
import { useVaultErrorText } from './useVaultErrorText';

type Values = { mode: 'generate' | 'enter'; field: string; value: string; comment: string };

/**
 * Rotate: a new version of the value, either generated on the server (it never reaches the browser) or typed. For a type
 * with fields the field to change is chosen. Says that this changes the stored value only: not the password at the database
 * or the service itself.
 */
export function RotateDialog({ secret, env, onRotated, onClose }: { env?: string; secret: Omit<SecretSummary, 'usedBy'> & { name: string }; onRotated: (secret: SecretSummary) => void; onClose: () => void }) {
  const { t } = useI18n();
  const errorText = useVaultErrorText();
  const [options, setOptions] = useState<GenerateOptions>(DEFAULT_GENERATE);
  const [failure, setFailure] = useState<string | null>(null);
  // Only the types made of named fields ask which one; the text, the JSON document and the file are one value
  const fields = secret.type === 'login' || secret.type === 'keyvalue' || secret.type === 'certificate' ? (secret.fields ?? []) : [];
  const initial = useMemo<Values>(() => ({ mode: 'generate', field: '', value: '', comment: '' }), []);
  const rules: FormRules<Values> = {
    field: ((v: string) => (fields.length > 0 && v === '' ? { key: 'formRequired' } : null)) as Rule<string, Values>,
    value: ((v: string, all: Values) => (all.mode === 'enter' ? required<string, Values>()(v, all) : null)) as Rule<string, Values>,
  };
  const form = useForm<Values>({ initial, rules });
  const mode = form.values.mode;

  const send = async (v: Values) => {
    setFailure(null);
    const comment = v.comment.trim();
    try {
      const saved = await rotateSecret(consoleKitApi, secret.name, {
        ...(v.mode === 'generate' ? { generate: options } : { value: v.value }),
        ...(fields.length ? { field: v.field } : {}),
        ...(comment ? { comment } : {}),
      }, env);
      onRotated(saved);
      onClose();
    } catch (e) {
      setFailure(errorText(vaultError(e)));
    }
  };

  const labels = { field: t('vault.rotateField'), value: t('vault.rotateNewValue') };
  return (
    <FormDialog title={t('vault.rotateTitle', { name: secret.name })} size="md" onClose={onClose} form={form} onSubmit={send} labels={labels} submitLabel={t('vault.rotate')} cancelLabel={t('secrets.cancel')}>
      <p className="text-xs text-muted">{t('vault.rotateIntro')}</p>
      {fields.length > 0 && (
        <FormField form={form} name="field" label={labels.field}>
          {props => (
            <select {...props} className={INPUT_CLASS}>
              <option value="">{t('vault.rotateChooseField')}</option>
              {fields.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          )}
        </FormField>
      )}
      <fieldset className="space-y-2 text-xs">
        <legend className="sr-only">{t('vault.rotateHow')}</legend>
        {(['generate', 'enter'] as const).map(choice => (
          <label key={choice} className="flex items-start gap-2 text-text">
            <input type="radio" name={`${form.formId}-mode`} className="mt-0.5 accent-primary" checked={mode === choice} onChange={() => form.setValue('mode', choice)} />
            <span>{t(choice === 'generate' ? 'vault.rotateGenerate' : 'vault.rotateEnter')}</span>
          </label>
        ))}
      </fieldset>
      {mode === 'generate' ? (
        <div className="space-y-2">
          <GeneratorOptions value={options} onChange={setOptions} />
          <p className="text-xs text-subtle">{t('vault.rotateServerSide')}</p>
        </div>
      ) : (
        <FormField form={form} name="value" label={labels.value} required>
          {props => <input {...props} type="password" autoComplete="new-password" className={INPUT_CLASS} />}
        </FormField>
      )}
      <FormField form={form} name="comment" label={t('vault.rotateComment')}>
        {props => <input {...props} autoComplete="off" className={INPUT_CLASS} />}
      </FormField>
      <p className="text-xs text-warning">{t('vault.rotateNote')}</p>
      {failure && <p role="alert" className="text-xs text-error break-words">{failure}</p>}
    </FormDialog>
  );
}
