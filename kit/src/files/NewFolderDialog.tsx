import { FormDialog } from '../form/FormDialog';
import { FormField } from '../form/FormField';
import { INPUT_CLASS } from '../form/styles';
import { useForm } from '../form/useForm';
import { custom, required } from '../form/rules';
import { useTranslations } from '../i18n/translations';
import { validName } from './api';
import messages from './messages';

/**
 * The "New folder" dialog: a name that follows the server's name rules, Create disabled while it is blank or invalid. Mount it
 * for each opening, so it starts empty; it does not close by itself (call `onClose` when `onCreate` worked).
 */
export function NewFolderDialog({ onClose, onCreate, title }: { onClose: () => void; onCreate: (name: string) => Promise<unknown>; title?: string }) {
  const { t } = useTranslations(messages);
  const form = useForm({
    initial: { name: '' },
    rules: { name: [required(), custom<string>(value => (validName(value) ? null : t('files.invalidName')))] },
  });
  return (
    <FormDialog
      onClose={onClose}
      title={title ?? t('files.newFolder')}
      form={form}
      onSubmit={async ({ name }) => { await onCreate(name); }}
      labels={{ name: t('files.folderName') }}
      submitLabel={t('files.create')}
      cancelLabel={t('files.cancel')}
    >
      <FormField form={form} name="name" label={t('files.folderName')} required>
        {p => <input {...p} type="text" autoFocus autoComplete="off" spellCheck={false} className={INPUT_CLASS} />}
      </FormField>
    </FormDialog>
  );
}
