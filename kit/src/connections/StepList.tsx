import { useTranslations } from '../i18n/translations';
import messages from './messages';

/** The steps of a dialog by name, the current one marked (`aria-current="step"`), for sighted people and screen readers alike. */
export function StepList({ steps, current }: { steps: readonly { id: string; label: string }[]; current: string }) {
  const { t } = useTranslations(messages);
  const at = steps.findIndex(step => step.id === current);
  return (
    <ol aria-label={t('connections.stepsLabel')} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      {steps.map((step, index) => {
        const active = index === at;
        return (
          <li key={step.id} aria-current={active ? 'step' : undefined} className={`flex items-center gap-1.5 ${index < steps.length - 1 ? "after:content-['›'] after:ml-1 after:text-subtle" : ''} ${active ? 'text-heading font-medium' : index < at ? 'text-muted' : 'text-subtle'}`}>
            <span aria-hidden className={`inline-flex items-center justify-center w-5 h-5 rounded-full border text-[11px] ${active ? 'bg-primary text-on-primary border-primary' : 'border-border'}`}>{index + 1}</span>
            {step.label}
          </li>
        );
      })}
    </ol>
  );
}
