import { memo, type ReactNode } from 'react';
import { matchRange } from './search';
import type { SelectOption } from './types';

/** The text with the part matching the (folded) query marked. */
export function Highlight({ text, q }: { text: string; q: string }): ReactNode {
  const range = q ? matchRange(text, q) : null;
  if (!range) return text;
  return (
    <>
      {text.slice(0, range[0])}
      <mark className="rounded-sm bg-primary/25 text-inherit">{text.slice(range[0], range[1])}</mark>
      {text.slice(range[1])}
    </>
  );
}

function CheckMark() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10">
      <path d="M1.5 5.5l2.5 2.5 4.5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A checkmark for the selected option; a checkbox for every option of a multi-select. */
function Check({ checked, box }: { checked: boolean; box: boolean }) {
  if (box) {
    return (
      <span aria-hidden className={`inline-flex shrink-0 items-center justify-center w-4 h-4 rounded border ${checked ? 'bg-primary border-primary text-on-primary' : 'border-border'}`}>
        {checked && <CheckMark />}
      </span>
    );
  }
  return <span aria-hidden className="inline-flex shrink-0 w-4 justify-center">{checked && <CheckMark />}</span>;
}

const ROW = 'flex items-center gap-2 min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md text-sm sm:text-xs select-none scroll-mt-7';

interface RowProps {
  id: string;
  option: SelectOption;
  index: number;
  active: boolean;
  selected: boolean;
  disabled: boolean;
  multiple: boolean;
  /** The folded search text, for the highlight. */
  q: string;
  onHover: (index: number) => void;
  onChoose: (index: number) => void;
}

function Row({ id, option, index, active, selected, disabled, multiple, q, onHover, onChoose }: RowProps) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      onMouseMove={() => { if (!disabled) onHover(index); }}
      // Keeps focus on the button or the search field
      onMouseDown={e => e.preventDefault()}
      onClick={() => onChoose(index)}
      className={`${ROW} ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'} ${active ? 'bg-control-hover' : ''} ${selected ? 'text-accent font-medium' : 'text-text'}`}
    >
      <Check checked={selected} box={multiple} />
      {option.icon && <span aria-hidden className="inline-flex shrink-0">{option.icon}</span>}
      <span className="min-w-0 flex-1">
        <span data-option-label className="block truncate" title={option.label}><Highlight text={option.label} q={q} /></span>
        {option.description && (
          <span className={`block truncate text-[11px] font-normal text-subtle${option.mono ? ' font-mono' : ''}`} title={option.description}><Highlight text={option.description} q={q} /></span>
        )}
      </span>
    </div>
  );
}

/** One option of the list; memoised so a hover or a keystroke re-renders only the rows that change. */
export const OptionRow = memo(Row);

/** The last row of a creatable list: "Add “text”". */
export function CreateRow({ id, text, active, disabled, onHover, onChoose, index }: {
  id: string; text: string; active: boolean; disabled: boolean; index: number; onHover: (i: number) => void; onChoose: (i: number) => void;
}) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={false}
      aria-disabled={disabled || undefined}
      onMouseMove={() => { if (!disabled) onHover(index); }}
      onMouseDown={e => e.preventDefault()}
      onClick={() => onChoose(index)}
      className={`${ROW} text-accent ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'} ${active ? 'bg-control-hover' : ''}`}
    >
      <span aria-hidden className="inline-flex shrink-0 w-4 justify-center text-base leading-none">+</span>
      <span data-option-label className="min-w-0 flex-1 truncate" title={text}>{text}</span>
    </div>
  );
}
