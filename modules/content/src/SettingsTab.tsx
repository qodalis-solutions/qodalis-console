import { useState } from 'react';
import { ErrorState, SkeletonText, errorText, useApi, useAsync, useConsole } from '@qodalis/console-kit';
import { getSettings, saveSettings, type ContentSettings } from './api';
import { parseList } from './contentView';
import { useI18n } from './i18n';
import { Check, Field, INPUT, PRIMARY_BUTTON, TEXTAREA } from './ui';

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
  const [form, setForm] = useState({
    allowGuests: initial.allowGuests,
    autoApproveUsers: initial.autoApproveUsers,
    wordFilter: initial.wordFilter.join('\n'),
    maxLinks: String(initial.maxLinks),
    guestRateLimitPerHour: String(initial.guestRateLimitPerHour),
    editWindowMinutes: String(initial.editWindowMinutes),
    reportThreshold: String(initial.reportThreshold),
    defaultCommentsMode: initial.defaultCommentsMode,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm(prev => ({ ...prev, [key]: value }));
  const invalid = (key: (typeof NUMBER_FIELDS)[number][0], min: number) => !/^\d+$/.test(form[key].trim()) || Number(form[key]) < min;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    if (NUMBER_FIELDS.some(([key, min]) => invalid(key, min))) return;
    setSaving(true);
    setError(null);
    try {
      await saveSettings(api, {
        allowGuests: form.allowGuests,
        autoApproveUsers: form.autoApproveUsers,
        wordFilter: parseList(form.wordFilter.replace(/,/g, '\n')),
        maxLinks: Number(form.maxLinks),
        guestRateLimitPerHour: Number(form.guestRateLimitPerHour),
        editWindowMinutes: Number(form.editWindowMinutes),
        reportThreshold: Number(form.reportThreshold),
        defaultCommentsMode: form.defaultCommentsMode,
      });
      notify(t('content.settings.saved'), 'success');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4 max-w-2xl" noValidate>
      <div className="space-y-1">
        <Check label={t('content.settings.allowGuests')} checked={form.allowGuests} onChange={on => set('allowGuests', on)} />
        <p className="text-xs text-subtle pl-6">{t('content.settings.allowGuestsHint')}</p>
        <Check label={t('content.settings.autoApproveUsers')} checked={form.autoApproveUsers} onChange={on => set('autoApproveUsers', on)} />
      </div>
      <Field label={t('content.settings.wordFilter')} hint={t('content.settings.wordFilterHint')}>
        <textarea value={form.wordFilter} onChange={e => set('wordFilter', e.target.value)} rows={5} className={TEXTAREA} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        {NUMBER_FIELDS.map(([key, min]) => (
          <Field key={key} label={t(`content.settings.${key}`)} hint={t(`content.settings.${key}Hint`)} error={showErrors && invalid(key, min) ? t('content.settings.number', { min }) : null}>
            <input value={form[key]} onChange={e => set(key, e.target.value)} className={INPUT} inputMode="numeric" />
          </Field>
        ))}
        <Field label={t('content.settings.defaultCommentsMode')}>
          <select value={form.defaultCommentsMode} onChange={e => set('defaultCommentsMode', e.target.value as ContentSettings['defaultCommentsMode'])} className={INPUT}>
            <option value="open">{t('content.commentsMode.open')}</option>
            <option value="closed">{t('content.commentsMode.closed')}</option>
            <option value="hidden">{t('content.commentsMode.hidden')}</option>
          </select>
        </Field>
      </div>
      {error && <p role="alert" className="text-sm text-danger break-words">{error}</p>}
      <button type="submit" className={PRIMARY_BUTTON} disabled={saving}>{saving ? t('content.saving') : t('content.save')}</button>
    </form>
  );
}
