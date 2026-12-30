import { useTranslations } from '../i18n/translations';
import type { KitApi } from '../connections/api';
import { useKitApi } from '../connections/useKitApi';
import messages from '../connections/messages';
import { FormDialog } from '../form/FormDialog';
import { FormField } from '../form/FormField';
import { required } from '../form/rules';
import { INPUT_CLASS } from '../form/styles';
import { useForm } from '../form/useForm';
import { getSecret, putSecret } from './api';

/**
 * A small dialog to save a shared secret (a name and a text value) without leaving the page. It never replaces a secret
 * that exists: the name must be free. `onCreated` gets the new secret's name; the dialog does not close by itself.
 */
export function NewSecretDialog({ api, onClose, onCreated }: { api?: KitApi; onClose: () => void; onCreated: (name: string) => void }) {
  const { t } = useTranslations(messages);
  const client = useKitApi(api);
  const form = useForm({ initial: { name: '', value: '' }, rules: { name: required(), value: required() } });
  return (
    <FormDialog
      onClose={onClose}
      title={t('secrets.newSecretTitle')}
      form={form}
      submitLabel={t('secrets.newSecretCreate')}
      labels={{ name: t('secrets.newSecretName'), value: t('secrets.newSecretValue') }}
      onSubmit={async values => {
        const name = values.name.trim();
        // Writing to a name that exists would replace its value: stop there
        const exists = await getSecret(client, name).then(() => true, () => false);
        if (exists) {
          form.setServerError('name', t('secrets.newSecretExists'));
          return;
        }
        await putSecret(client, name, { value: values.value, type: 'text' });
        onCreated(name);
      }}
    >
      <FormField form={form} name="name" label={t('secrets.newSecretName')} required>
        {props => <input {...props} type="text" autoComplete="off" autoFocus className={INPUT_CLASS} />}
      </FormField>
      <FormField form={form} name="value" label={t('secrets.newSecretValue')} required>
        {props => <input {...props} type="password" autoComplete="new-password" className={INPUT_CLASS} />}
      </FormField>
    </FormDialog>
  );
}
