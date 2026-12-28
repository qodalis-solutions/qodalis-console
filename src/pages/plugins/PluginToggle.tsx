import { useState } from 'react';
import { Switch } from '@qodalis/console-kit';
import { useI18n } from '../../i18n';

/** A module's enable/disable switch; disabled while the change is sent. */
export default function PluginToggle({ enabled, onToggle, className = '', label: fixedLabel, disabled = false, title }: {
  enabled: boolean;
  onToggle: () => Promise<void>;
  className?: string;
  /** The switch's name when it is not the module's enable/disable (the same in both states). */
  label?: string;
  disabled?: boolean;
  /** Replaces the label as the tooltip (why the switch is disabled). */
  title?: string;
}) {
  const [toggling, setToggling] = useState(false);
  const { t } = useI18n();

  async function toggle() {
    setToggling(true);
    try {
      await onToggle();
    } finally {
      setToggling(false);
    }
  }

  const label = fixedLabel ?? (enabled ? t('plugins.disablePlugin') : t('plugins.enablePlugin'));
  return (
    // Never the card's link: the switch sits on the card
    <span onClick={e => { e.preventDefault(); e.stopPropagation(); }} className="inline-flex">
      <Switch checked={enabled} onChange={() => { void toggle(); }} aria-label={label} title={title ?? label} disabled={toggling || disabled} className={className} />
    </span>
  );
}
