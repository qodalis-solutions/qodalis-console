/** The row checkbox of the lists: a native box with the indeterminate state; a Shift+click asks for a range. */
export function SelectCheckbox({ checked, onToggle, label, indeterminate = false, disabled = false }: {
  checked: boolean;
  onToggle: (range: boolean) => void;
  label: string;
  indeterminate?: boolean;
  disabled?: boolean;
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      ref={el => { if (el) el.indeterminate = indeterminate && !checked; }}
      onChange={() => {}}
      onClick={e => {
        e.stopPropagation();
        onToggle(e.shiftKey);
      }}
      className="h-4 w-4 accent-primary cursor-pointer disabled:cursor-not-allowed"
    />
  );
}
