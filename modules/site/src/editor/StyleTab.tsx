import type { BlockDefinition } from '@qodalis/site-engine';
import type { BlockNode } from '../api';
import { useI18n } from '../i18n';
import type { Device } from './model';

export interface StyleTabProps {
  /** The selected block. */
  block: BlockNode;
  /** Its catalogue entry. */
  definition: BlockDefinition;
  /** The device chosen in the top bar: the look is set for this width. */
  device: Device;
  /** Called with a PARTIAL object of the block's style (the next engine update defines it). */
  onChange: (patch: Record<string, unknown>) => void;
}

/**
 * The Style tab of the right panel. A shell: the engine has no style properties yet, so this says so and keeps the place (and the tab)
 * the controls will fill; `block`, `definition`, `device` and `onChange` are what they will use.
 */
export default function StyleTab({ definition }: StyleTabProps) {
  const { t, blockTitle } = useI18n();
  return (
    <div className="space-y-4" data-testid="style-tab">
      <header>
        <h2 className="text-sm font-medium text-heading">{blockTitle(definition.type, definition.title)}</h2>
        <p className="text-xs text-subtle">{t('site.canvas.right.style')}</p>
      </header>
      <div className="rounded-lg border border-dashed border-border bg-control px-3 py-4 text-center">
        <p className="text-sm font-medium text-heading">{t('site.canvas.style.soon')}</p>
        <p className="mt-1 text-xs text-muted">{t('site.canvas.style.soonHint')}</p>
      </div>
    </div>
  );
}
