import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';

export interface Choice {
  value: string;
  label: string;
  /** Swatch variant: the fill (a CSS colour or gradient); `null` draws a crossed-out "none" swatch; absent: the label is the content. */
  fill?: string | null;
  /** Drawn as a missing colour. */
  missing?: boolean;
}

export interface ChoiceGroupProps {
  /** The id of the element that names the group. */
  labelledBy: string;
  describedBy?: string;
  choices: readonly Choice[];
  /** The value the layer holds itself. */
  value: string | undefined;
  /** The value shown muted when the layer holds none. */
  inherited?: string;
  variant: 'segment' | 'swatch';
  disabled?: boolean;
  onChange: (value: string) => void;
}

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** A radio group of buttons: one tab stop (the chosen value, else the inherited one, else the first), arrows move and choose, Home and End go to the ends. */
export function ChoiceGroup({ labelledBy, describedBy, choices, value, inherited, variant, disabled, onChange }: ChoiceGroupProps) {
  const group = useRef<HTMLDivElement>(null);
  const stop = choices.findIndex(c => c.value === (value ?? inherited));
  const tabbable = stop >= 0 ? stop : 0;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const at = Math.max(0, choices.findIndex(c => c.value === (value ?? inherited)));
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1 : (at + step + choices.length) % choices.length;
    onChange(choices[next].value);
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-disabled={disabled || undefined}
      onKeyDown={onKeyDown}
      className={variant === 'segment' ? 'inline-flex max-w-full flex-wrap overflow-hidden rounded-lg border border-border' : 'flex flex-wrap gap-1.5'}
    >
      {choices.map((choice, index) => {
        const own = value === choice.value;
        const shown = !own && value === undefined && inherited === choice.value;
        return (
          <button
            key={choice.value}
            type="button"
            role="radio"
            aria-checked={own}
            aria-label={variant === 'swatch' ? choice.label : undefined}
            title={choice.label}
            data-inherited={shown || undefined}
            disabled={disabled}
            tabIndex={index === tabbable ? 0 : -1}
            onClick={() => onChange(choice.value)}
            className={variant === 'segment' ? segmentClass(own, shown) : swatchClass(own, shown)}
          >
            {variant === 'segment' ? choice.label : <Swatch choice={choice} />}
          </button>
        );
      })}
    </div>
  );
}

const segmentClass = (own: boolean, shown: boolean) =>
  `px-2 py-1 text-xs ${FOCUS} focus-visible:ring-inset ${own ? 'bg-primary text-on-primary' : shown ? 'bg-control text-muted italic opacity-70' : 'bg-control text-text enabled:hover:bg-control-hover'} disabled:cursor-not-allowed disabled:opacity-60`;
const swatchClass = (own: boolean, shown: boolean) =>
  `h-7 w-7 rounded-full p-0.5 ${FOCUS} ${own ? 'ring-2 ring-primary' : shown ? 'ring-1 ring-border opacity-60' : 'ring-1 ring-border enabled:hover:ring-primary'} disabled:cursor-not-allowed disabled:opacity-60`;

function Swatch({ choice }: { choice: Choice }): ReactNode {
  const base = 'flex h-full w-full items-center justify-center overflow-hidden rounded-full text-[10px] leading-none';
  if (choice.missing) return <span aria-hidden className={`${base} border border-dashed border-error text-error`}>?</span>;
  if (choice.fill === null) {
    return <span aria-hidden className={`${base} border border-border bg-field text-subtle`} style={{ backgroundImage: 'linear-gradient(135deg, transparent 46%, currentColor 46%, currentColor 54%, transparent 54%)' }} />;
  }
  if (choice.fill === undefined) return <span aria-hidden className={`${base} border border-border bg-control text-text`}>{choice.label.slice(0, 2)}</span>;
  const style: CSSProperties = { background: choice.fill };
  return <span aria-hidden className={`${base} border border-border`} style={style} />;
}
