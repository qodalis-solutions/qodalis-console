import { FormDialog, FormField, SelectField, maxLength, required, useForm } from '@qodalis/console-kit';
import type { DataExplorerSource } from '../api';
import { useI18n } from '../i18n';

export type SaveDialogMode = 'create' | 'edit' | 'rename';

/** What the form holds; `available` says whether the query is for this source or for any source of its language. */
export type SaveValues = {
  name: string;
  description: string;
  available: 'source' | 'any';
  shared: boolean;
};

const INPUT = 'w-full px-3 py-1.5 text-sm bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary aria-[invalid=true]:border-error aria-[invalid=true]:focus:ring-error';

export const NAME_MAX = 120;
export const DESCRIPTION_MAX = 500;

export interface SaveDialogProps {
  mode: SaveDialogMode;
  /** The dialog's heading. */
  title: string;
  /** The source the query belongs to (its name and language are what "Available for" offers). */
  source: DataExplorerSource;
  initial?: Partial<SaveValues>;
  /** The caller may share (`manageSavedQueries` on a server store): the "Shared" checkbox is shown. */
  canShare: boolean;
  /** The queries are kept in this browser: said under the form. */
  local: boolean;
  /** Saves; a failure throws an Error with the text to show in the dialog. The dialog closes when it returns. */
  onSubmit: (values: SaveValues) => Promise<void>;
  onClose: () => void;
}

/**
 * Name, description, "Available for" and (with the permission) "Shared" of a saved query, as a `FormDialog`: Save stays
 * disabled while the name is empty or too long. `rename` asks only for the name.
 */
export default function SaveDialog({ mode, title, source, initial, canShare, local, onSubmit, onClose }: SaveDialogProps) {
  const { t } = useI18n();
  const form = useForm<SaveValues>({
    initial: { name: '', description: '', available: 'source', shared: false, ...initial },
    rules: {
      name: [required(), maxLength(NAME_MAX)],
      description: maxLength(DESCRIPTION_MAX),
    },
  });
  const sharedField = form.field('shared');
  return (
    <FormDialog
      onClose={onClose}
      title={title}
      form={form}
      labels={{ name: t('saved.fieldName'), description: t('saved.fieldDescription') }}
      submitLabel={t('saved.save')}
      cancelLabel={t('saved.cancel')}
      onSubmit={async values => {
        await onSubmit({ ...values, name: values.name.trim(), description: values.description.trim() });
        onClose();
      }}
    >
      <FormField form={form} name="name" label={t('saved.fieldName')} required>
        {p => <input {...p} className={INPUT} autoComplete="off" autoFocus />}
      </FormField>
      {mode !== 'rename' && (
        <>
          <FormField form={form} name="description" label={t('saved.fieldDescription')}>
            {p => <textarea {...p} rows={2} className={INPUT} />}
          </FormField>
          <SelectField
            form={form}
            name="available"
            label={t('saved.fieldAvailable')}
            options={[
              { value: 'source', label: t('saved.availableThis', { source: source.name }) },
              { value: 'any', label: t('saved.availableAny', { language: source.language }) },
            ]}
          />
          {canShare && (
            <label htmlFor={sharedField.id} className="flex items-start gap-2 text-xs text-text">
              <input
                type="checkbox"
                id={sharedField.id}
                name={sharedField.name}
                checked={form.values.shared}
                onChange={sharedField.onChange}
                className="mt-0.5 h-4 w-4 accent-primary"
              />
              <span>{t('saved.fieldShared')}</span>
            </label>
          )}
        </>
      )}
      {local && <p className="text-xs text-subtle">{t('saved.savedLocalHint')}</p>}
    </FormDialog>
  );
}
