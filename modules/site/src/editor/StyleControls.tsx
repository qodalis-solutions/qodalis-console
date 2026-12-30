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
  /** The value shown outlined when the layer holds none of its own but a wider layer does. */
  inherited?: string;
  /** The engine's default, shown dimmed when nothing is set and nothing is inherited. */
  defaultValue?: string;
  variant: 'segment' | 'swatch';
  disabled?: boolean;
  onChange: (value: string) => void;
}

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** A radio group of buttons: one tab stop (the chosen value, else the inherited one, else the first), arrows move and choose, Home and End go to the ends. */
export function ChoiceGroup({ labelledBy, describedBy, choices, value, inherited, defaultValue, variant, disabled, onChange }: ChoiceGroupProps) {
  const group = useRef<HTMLDivElement>(null);
  const stop = choices.findIndex(c => c.value === (value ?? inherited ?? defaultValue));
  const tabbable = stop >= 0 ? stop : 0;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const at = Math.max(0, choices.findIndex(c => c.value === (value ?? inherited ?? defaultValue)));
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
      className={variant === 'segment' ? 'flex w-full gap-0.5 rounded-lg bg-control p-0.5' : 'flex flex-wrap gap-2'}
    >
      {choices.map((choice, index) => {
        const own = value === choice.value;
        const shown = !own && value === undefined && inherited === choice.value;
        const dimmed = !own && !shown && value === undefined && inherited === undefined && defaultValue === choice.value;
        return (
          <button
            key={choice.value}
            type="button"
            role="radio"
            aria-checked={own}
            aria-label={variant === 'swatch' ? choice.label : undefined}
            title={choice.label}
            data-inherited={shown || undefined}
            data-default={dimmed || undefined}
            disabled={disabled}
            tabIndex={index === tabbable ? 0 : -1}
            onClick={() => onChange(choice.value)}
            className={variant === 'segment' ? segmentClass(own, shown, dimmed) : swatchClass(own, shown, dimmed)}
          >
            {variant === 'segment' ? choice.label : <Swatch choice={choice} own={own} />}
          </button>
        );
      })}
    </div>
  );
}

const segmentClass = (own: boolean, shown: boolean, dimmed: boolean) =>
  `min-w-0 flex-1 truncate rounded-md px-1.5 py-1 text-xs ${FOCUS} ${
    own
      ? 'bg-primary font-medium text-on-primary'
      : shown
        ? 'border border-dashed border-primary bg-transparent text-primary opacity-80'
        : dimmed
          ? 'bg-primary/25 text-heading opacity-70'
          : 'text-text enabled:hover:bg-control-hover'
  } disabled:cursor-not-allowed disabled:opacity-60`;
const swatchClass = (own: boolean, shown: boolean, dimmed: boolean) =>
  `relative h-6 w-6 shrink-0 rounded-full p-px ${FOCUS} ${
    own
      ? 'ring-2 ring-primary'
      : shown
        ? 'border-2 border-dashed border-primary opacity-80'
        : dimmed
          ? 'ring-1 ring-primary/60 opacity-70'
          : 'ring-1 ring-border enabled:hover:ring-primary'
  } disabled:cursor-not-allowed disabled:opacity-60`;

function Check() {
  return (
    <span aria-hidden data-check className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary text-on-primary">
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5 9-10" /></svg>
    </span>
  );
}

function Swatch({ choice, own }: { choice: Choice; own: boolean }): ReactNode {
  return (
    <>
      <SwatchFace choice={choice} />
      {own && <Check />}
    </>
  );
}

function SwatchFace({ choice }: { choice: Choice }): ReactNode {
  const base = 'flex h-full w-full items-center justify-center overflow-hidden rounded-full text-[10px] leading-none';
  if (choice.missing) return <span aria-hidden className={`${base} border border-dashed border-error text-error`}>?</span>;
  if (choice.fill === null) {
    return <span aria-hidden className={`${base} border border-border bg-field text-subtle`} style={{ backgroundImage: 'linear-gradient(135deg, transparent 46%, currentColor 46%, currentColor 54%, transparent 54%)' }} />;
  }
  if (choice.fill === undefined) return <span aria-hidden className={`${base} border border-border bg-control text-text`}>{choice.label.slice(0, 2)}</span>;
  const style: CSSProperties = { background: choice.fill };
  return <span aria-hidden className={`${base} border border-border`} style={style} />;
}
