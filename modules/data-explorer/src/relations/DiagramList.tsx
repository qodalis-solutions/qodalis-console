import { useMemo, useState } from 'react';
import { EmptyState, PAGE_SIZES, Pagination } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import type { DiagramModel, ModelEdge } from './model';

/** The words of a referential rule (`no action`, `set null`, ...), translated when the page knows them. */
export function ruleText(t: ReturnType<typeof useI18n>['t'], rule: string | undefined): string {
  switch (rule) {
    case 'no action': return t('diagram.rule_noAction');
    case 'restrict': return t('diagram.rule_restrict');
    case 'cascade': return t('diagram.rule_cascade');
    case 'set null': return t('diagram.rule_setNull');
    case 'set default': return t('diagram.rule_setDefault');
    default: return rule ?? '';
  }
}

/** Whether a relation matches a search text (its objects, fields and constraint name). */
export function relationMatches(edge: ModelEdge, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const r = edge.relation;
  return [r.name ?? '', r.from.object, r.to.object, ...r.from.fields, ...r.to.fields].some(text => text.toLowerCase().includes(q));
}

/** The relations as a table: what the diagram shows, for a reader that wants text. */
export default function DiagramList({ model, query, label, onOpen }: { model: DiagramModel; query: string; label: string; onOpen: (id: string) => void }) {
  const { t } = useI18n();
  const [page, setPage] = useState(0);
  const [size, setSize] = useState<number>(PAGE_SIZES[0]);
  const rows = useMemo(() => model.edges.filter(e => relationMatches(e, query)), [model, query]);
  // A new search or new data starts at the first page
  const [seen, setSeen] = useState({ query, model });
  if (seen.query !== query || seen.model !== model) {
    setSeen({ query, model });
    setPage(0);
  }
  const shown = rows.slice(page * size, page * size + size);
  const objectButton = (id: string) => (
    <button type="button" onClick={() => onOpen(id)} className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded text-left">
      {model.byId.get(id)?.label ?? id}
    </button>
  );
  if (rows.length === 0) {
    return <EmptyState message={query.trim() ? t('diagram.listNoMatch', { q: query.trim() }) : t('diagram.noRelations')} />;
  }
  return (
    <div className="p-3 space-y-2">
      <div className="overflow-x-auto rounded-lg border border-border">
        <table aria-label={label} className="w-full text-xs">
          <thead>
            <tr className="border-b border-border text-subtle text-left uppercase tracking-wide">
              {(['colFrom', 'colFromFields', 'colTo', 'colToFields', 'colRules', 'colName'] as const).map(key => <th key={key} scope="col" className="px-3 py-2 font-medium">{t(`diagram.${key}`)}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map(edge => (
              <tr key={edge.id} className="border-b border-border last:border-0 align-top">
                <td className="px-3 py-2">{objectButton(edge.from)}</td>
                <td className="px-3 py-2 font-mono text-muted">{edge.relation.from.fields.join(', ')}{edge.nullable && <span className="ml-1.5 text-subtle font-sans">({t('diagram.nullable')})</span>}</td>
                <td className="px-3 py-2">{objectButton(edge.to)}</td>
                <td className="px-3 py-2 font-mono text-muted">{edge.relation.to.fields.join(', ')}</td>
                <td className="px-3 py-2 text-muted whitespace-nowrap">
                  {edge.relation.onDelete && <div>{t('diagram.onDelete', { rule: ruleText(t, edge.relation.onDelete) })}</div>}
                  {edge.relation.onUpdate && <div>{t('diagram.onUpdate', { rule: ruleText(t, edge.relation.onUpdate) })}</div>}
                </td>
                <td className="px-3 py-2 font-mono text-subtle break-all">{edge.relation.name ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pageSize={size} total={rows.length} onPage={setPage} onPageSize={s => { setSize(s); setPage(0); }} sizes={PAGE_SIZES} />
    </div>
  );
}
