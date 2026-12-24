import { FormDialog, FormField, pattern, required, useApi, useForm } from '@qodalis/console-kit';
import { NAME_PATTERN, duplicateFlow, errorCode } from './api';
import { useI18n } from './i18n';
import type { FlowListItem } from './types';
import { INPUT } from './ui';

/** Asks the new flow's name (and title); the server answers 409 `name_taken` for a name in use. `onDone` gets the copy. */
export default function DuplicateDialog({ flow, onClose, onDone }: { flow: Pick<FlowListItem, 'id' | 'name' | 'title'>; onClose: () => void; onDone: (copy: FlowListItem | undefined, name: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const suggestion = `${flow.name}-copy`;
  const form = useForm({
    initial: { name: NAME_PATTERN.test(suggestion) ? suggestion : '', title: flow.title ? t('flows.duplicate.titleCopy', { title: flow.title }) : '' },
    rules: { name: [required(), pattern(NAME_PATTERN, t('flows.duplicate.nameInvalid'))] },
  });
  return (
    <FormDialog
      title={t('flows.duplicate.title', { name: flow.name })}
      form={form}
      onClose={onClose}
      submitLabel={t('flows.duplicate.submit')}
      cancelLabel={t('flows.cancel')}
      labels={{ name: t('flows.duplicate.name') }}
      onSubmit={async values => {
        try {
          const copy = await duplicateFlow(api, flow.id, { name: values.name, ...(values.title.trim() ? { title: values.title.trim() } : {}) });
          onDone(copy, copy?.name ?? values.name);
        } catch (err) {
          if (errorCode(err) === 'name_taken' || (err as { status?: number }).status === 409) {
            form.setServerError('name', t('flows.duplicate.nameTaken', { name: values.name }));
            return;
          }
          throw err;
        }
      }}
    >
      <FormField form={form} name="name" label={t('flows.duplicate.name')} hint={t('flows.duplicate.nameHint')} required>
        {p => <input {...p} autoFocus autoComplete="off" spellCheck={false} className={`${INPUT} font-mono`} />}
      </FormField>
      <FormField form={form} name="title" label={t('flows.duplicate.titleLabel')}>
        {p => <input {...p} autoComplete="off" className={INPUT} />}
      </FormField>
    </FormDialog>
  );
}
