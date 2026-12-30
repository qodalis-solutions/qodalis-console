import { formatCell } from './dataView';

/** The first rows of a collection or a test as a table (read-only, scrolls sideways on a phone). */
export default function RowsTable({ columns, rows, label }: { columns: string[]; rows: Array<Record<string, unknown>>; label: string }) {
  return (
    <div className="overflow-x-auto border border-border rounded-lg">
      <table className="w-full text-xs" aria-label={label}>
        <thead className="bg-control text-muted">
          <tr>
            {columns.map(c => <th key={c} scope="col" className="px-2 py-1.5 text-left font-medium whitespace-nowrap">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t border-border">
              {columns.map(c => {
                const text = formatCell(row[c]);
                return <td key={c} className="px-2 py-1.5 align-top"><span title={text} className="block max-w-[16rem] truncate">{text}</span></td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
