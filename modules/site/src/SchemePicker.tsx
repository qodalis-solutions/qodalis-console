import { useI18n } from './i18n';
import type { schemeDots } from './themesView';

/** The colour schemes of a theme as small buttons with two dots (background and primary colour); `value` undefined is the theme's default look. */
export default function SchemePicker({ dots, value, onChange }: { dots: ReturnType<typeof schemeDots>; value: string | undefined; onChange: (scheme: string | undefined) => void }) {
  const { t } = useI18n();
  if (dots.length < 2) return null;
  return (
    <div role="group" aria-label={t('site.themes.preview.scheme')} className="flex flex-wrap gap-1.5">
      {dots.map(d => {
        const on = (value ?? 'default') === d.id;
        const name = d.name || t('site.themes.preview.default');
        return (
          <button key={d.id} type="button" aria-pressed={on} title={name} onClick={() => onChange(d.id === 'default' ? undefined : d.id)} className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs ${on ? 'border-primary bg-primary/10 text-heading' : 'border-border text-muted hover:bg-control-hover'}`}>
            <span aria-hidden="true" className="h-4 w-4 rounded-full border border-border" style={{ background: d.background ?? undefined, boxShadow: d.primary ? `inset -6px 0 0 ${d.primary}` : undefined }} />
            {name}
          </button>
        );
      })}
    </div>
  );
}
