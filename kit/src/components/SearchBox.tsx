import { useEffect, useState } from 'react';
import { useComponentText } from './componentText';

/**
 * A search box for a list the server searches (`q`). `value` is the text that is applied (from the page's query or
 * state); what is typed is applied through `onApply` once typing paused for `delay` ms (default 300), or at once by
 * Enter and by the clear button (Escape clears it too), so the list reloads once per search and the page can go back to the first one. The
 * box follows `value` when the page changes it (back/forward, a link). Empty text is applied as an empty string.
 */
export default function SearchBox({ value, onApply, label, placeholder, delay = 300, className = '', inputClassName = '' }: {
  /** The applied text. */
  value: string;
  onApply: (value: string) => void;
  /** The accessible name (and the placeholder unless `placeholder` is given). */
  label: string;
  placeholder?: string;
  delay?: number;
  className?: string;
  inputClassName?: string;
}) {
  const text = useComponentText();
  const [typed, setTyped] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setTyped(value);
  }
  useEffect(() => {
    if (typed.trim() === value.trim()) return;
    const timer = setTimeout(() => onApply(typed.trim()), delay);
    return () => clearTimeout(timer);
  }, [typed, value, delay, onApply]);

  const clear = () => {
    setTyped('');
    if (value !== '') onApply('');
  };

  return (
    <div className={`relative w-full sm:w-56 ${className}`}>
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
        value={typed}
        onChange={e => setTyped(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (typed.trim() !== value.trim()) onApply(typed.trim());
          } else if (e.key === 'Escape' && typed !== '') {
            // Clears the box (browsers differ on a search input) and is the box's: a page's own Escape stays out of it
            e.preventDefault();
            clear();
          }
        }}
        autoComplete="off"
        spellCheck={false}
        className={`w-full pl-3 pr-8 py-1.5 text-sm bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary [&::-webkit-search-cancel-button]:appearance-none ${inputClassName}`}
      />
      {typed !== '' && (
        <button type="button" onClick={clear} aria-label={text('selectClear')} className="absolute inset-y-0 right-0 px-2 text-subtle hover:text-text focus-visible:outline-none focus-visible:text-text">
          <span aria-hidden>✕</span>
        </button>
      )}
    </div>
  );
}
