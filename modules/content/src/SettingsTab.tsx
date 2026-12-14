import { ErrorState, FormField, SkeletonText, SubmitButton, integer, required, useApi, useAsync, useConsole, useForm } from '@qodalis/console-kit';
import { getSettings, saveSettings, type ContentSettings } from './api';
import { parseList } from './contentView';
import { useI18n } from './i18n';
import { Check, INPUT, TEXTAREA } from './ui';

/** The moderation settings (`content:admin`); the word filter is one word or phrase per line. */
export default function SettingsTab() {
  const { t } = useI18n();
  const api = useApi();
  const loaded = useAsync(() => getSettings(api), [api]);
  if (loaded.loading && !loaded.data) return <SkeletonText lines={6} label={t('content.loading')} />;
  if (!loaded.data) return <ErrorState title={t('content.settings.loadFailed')} error={loaded.error} onRetry={loaded.refetch} />;
  return <SettingsForm initial={loaded.data} />;
}

const NUMBER_FIELDS = [
  ['maxLinks', 0],
  ['guestRateLimitPerHour', 1],
  ['editWindowMinutes', 0],
  ['reportThreshold', 1],
] as const;

function SettingsForm({ initial }: { initial: ContentSettings }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const form = useForm({
    initial: {
      allowGuests: initial.allowGuests,
      autoApproveUsers: initial.autoApproveUsers,
      wordFilter: initial.wordFilter.join('\n'),
      maxLinks: String(initial.maxLinks),
      guestRateLimitPerHour: String(initial.guestRateLimitPerHour),
      editWindowMinutes: String(initial.editWindowMinutes),
      reportThreshold: String(initial.reportThreshold),
      defaultCommentsMode: initial.defaultCommentsMode as ContentSettings['defaultCommentsMode'],
    },
    rules: Object.fromEntries(NUMBER_FIELDS.map(([key, min]) => [key, [required(), integer({ min })]])),
  });
  const values = form.values;
  const labels = Object.fromEntries(NUMBER_FIELDS.map(([key]) => [key, t(`content.settings.${key}`)]));

  const save = async () => {
    await saveSettings(api, {
      allowGuests: values.allowGuests,
      autoApproveUsers: values.autoApproveUsers,
      wordFilter: parseList(values.wordFilter.replace(/,/g, '\n')),
      maxLinks: Number(values.maxLinks),
      guestRateLimitPerHour: Number(values.guestRateLimitPerHour),
      editWindowMinutes: Number(values.editWindowMinutes),
      reportThreshold: Number(values.reportThreshold),
      defaultCommentsMode: values.defaultCommentsMode,
    });
    notify(t('content.settings.saved'), 'success');
  };

  return (
    <form id={form.formId} onSubmit={form.handleSubmit(save)} className="space-y-4 max-w-2xl" noValidate>
      <div className="space-y-1">
        <Check label={t('content.settings.allowGuests')} checked={values.allowGuests} onChange={on => form.setValue('allowGuests', on)} />
        <p className="text-xs text-subtle pl-6">{t('content.settings.allowGuestsHint')}</p>
        <Check label={t('content.settings.autoApproveUsers')} checked={values.autoApproveUsers} onChange={on => form.setValue('autoApproveUsers', on)} />
      </div>
      <FormField form={form} name="wordFilter" label={t('content.settings.wordFilter')} hint={t('content.settings.wordFilterHint')}>
        {p => <textarea {...p} rows={5} className={TEXTAREA} />}
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        {NUMBER_FIELDS.map(([key]) => (
          <FormField key={key} form={form} name={key} label={t(`content.settings.${key}`)} hint={t(`content.settings.${key}Hint`)}>
            {p => <input {...p} className={INPUT} inputMode="numeric" />}
          </FormField>
        ))}
        <FormField form={form} name="defaultCommentsMode" label={t('content.settings.defaultCommentsMode')}>
          {p => (
            <select {...p} className={INPUT}>
              <option value="open">{t('content.commentsMode.open')}</option>
              <option value="closed">{t('content.commentsMode.closed')}</option>
              <option value="hidden">{t('content.commentsMode.hidden')}</option>
            </select>
          )}
        </FormField>
      </div>
      {form.submitError && <p role="alert" className="text-sm text-error break-words">{form.submitError}</p>}
      <SubmitButton form={form} labels={labels} savingLabel={t('content.saving')}>{t('content.save')}</SubmitButton>
    </form>
  );
}
