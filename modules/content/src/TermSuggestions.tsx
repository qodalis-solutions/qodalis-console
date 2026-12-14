/** A list of suggested values under the input (`role="listbox"`); mouse-down picks, so the input keeps its focus. */
export function SuggestionList({ id, label, options, onPick, className }: { id: string; label: string; options: string[]; onPick: (value: string) => void; className: string }) {
  const shown = options;
  if (shown.length === 0) return null;
  return (
    <ul id={id} role="listbox" aria-label={label} className={className}>
      {shown.map(value => (
        <li key={value} role="option" aria-selected={false}>
          <button type="button" tabIndex={-1} className="w-full text-left px-2 py-1 text-xs hover:bg-control" onMouseDown={e => { e.preventDefault(); onPick(value); }}>{value}</button>
        </li>
      ))}
    </ul>
  );
}
