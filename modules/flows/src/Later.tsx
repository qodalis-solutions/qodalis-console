import { ExtensionLink } from '@qodalis/console-kit';
import { useI18n } from './i18n';
import { BUTTON } from './ui';

/**
 * Stands where a part of a later task of the plan (`docs/superpowers/plans/2026-12-24-flows-and-events.md`) goes: it says
 * so instead of showing a half-built page.
 */
export default function Later({ task, back = true }: { task: string; back?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="p-4 sm:p-6 space-y-3" data-testid="later-page" data-task={task}>
      <h3 className="text-sm font-medium text-heading">{t('flows.later.title')}</h3>
      <p className="text-xs text-muted">{t('flows.later.message')}</p>
      {back && <ExtensionLink to="/" className={`inline-block ${BUTTON}`}>{t('flows.back')}</ExtensionLink>}
    </div>
  );
}
