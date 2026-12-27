import { useEffect, useState, type ReactNode } from 'react';
import {
  API_PAGE_SIZES, Badge, ContextMenu, DropdownMenu, ErrorState, Pagination, SearchBox, SkeletonList, Tree,
  type TreeNode,
} from '@qodalis/console-kit';
import type { DataExplorerField, DataExplorerObject, DataExplorerSource } from '../api';
import { capabilitiesOf, kindOf, termsOf } from '../capabilities';
import { useI18n, type Translate } from '../i18n';
import { noun, nouns } from '../terms';
import { BUTTON } from '../ui';
import { keyPrefix, useObjectActions, type ObjectHandlers } from './actions';
import { useObjects, type Descriptions } from './useObjects';

type NodeData =
  | { kind: 'object'; object: DataExplorerObject }
  | { kind: 'group' }
  | { kind: 'field' }
  | { kind: 'retry'; object: string };

/** Schema groups open by themselves up to this many. */
const MAX_AUTO_OPEN = 5;

const dataOf = (node: TreeNode) => node.data as NodeData | undefined;

export interface ObjectTreeProps {
  source: DataExplorerSource;
  descriptions: Descriptions;
  handlers: ObjectHandlers;
  /** Told the names of the objects the list holds each time it changes (the editor completes with them). */
  onListed?: (names: string[]) => void;
}

function KeyBadge({ field, t }: { field: DataExplorerField; t: Translate }) {
  if (!field.key) return null;
  const label = { primary: t('tree.keyPrimary'), unique: t('tree.keyUnique'), foreign: t('tree.keyForeign') }[field.key];
  return <Badge variant="info">{label}</Badge>;
}

/**
 * The objects of the active source as one tree, whatever its kind: relational sources group by namespace when the page
 * holds several, key-value sources group the keys by their prefix, the others list their objects. An object opens to its
 * fields (the source's `describe`, loaded once and cached). The list is searched and paged by the server.
 */
export default function ObjectTree({ source, descriptions, handlers, onListed }: ObjectTreeProps) {
  const { t, formatNumber } = useI18n();
  const objects = useObjects(source);
  const listed = objects.items.map(o => o.name).join('\u0001');
  useEffect(() => {
    if (onListed) onListed(listed ? listed.split('\u0001') : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listed]);
  const { items: actionItems, activate } = useObjectActions(source, handlers);
  const caps = capabilitiesOf(source);
  const terms = termsOf(source);
  const kind = kindOf(source);
  const things = nouns(t, terms.object);
  const describable = caps.describe && kind !== 'keyvalue';
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // Schema groups open by themselves when there are few; the ones the person closed stay closed
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const autoOpen: string[] = [];
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [menu, setMenu] = useState<{ object: DataExplorerObject; point: { x: number; y: number } } | null>(null);
  const nodes = ((): TreeNode[] => {
    const retryLabel = t('tree.fieldsRetry', { fields: nouns(t, terms.field) });
    const typeBadge = (o: DataExplorerObject): ReactNode => {
      const text = o.subtype ?? o.type;
      if (!text || text === terms.object) return undefined;
      return <Badge variant="neutral">{text === 'view' ? t('tree.typeView') : text}</Badge>;
    };
    const fieldNode = (o: DataExplorerObject, f: DataExplorerField): TreeNode => ({
      id: `f:${o.name}\u0001${f.name}`,
      label: f.name,
      detail: f.nullable ? `${f.type} · ${t('tree.nullable')}` : f.type,
      badge: f.key ? <KeyBadge field={f} t={t} /> : undefined,
      data: { kind: 'field' } satisfies NodeData,
    });
    const objectNode = (o: DataExplorerObject): TreeNode => {
      const description = describable ? descriptions.get(source.name, o.name) : undefined;
      let children: TreeNode[] | undefined;
      if (description?.status === 'ok') children = description.details.fields.map(f => fieldNode(o, f));
      else if (description?.status === 'failed') {
        children = [{ id: `r:${o.name}`, label: retryLabel, data: { kind: 'retry', object: o.name } satisfies NodeData }];
      }
      return {
        id: `o:${o.name}`,
        label: o.label,
        badge: typeBadge(o),
        detail: o.rows !== undefined ? formatNumber(o.rows, { notation: 'compact' }) : undefined,
        hasChildren: describable && !(description?.status === 'ok' && children?.length === 0),
        children,
        loading: description?.status === 'loading',
        data: { kind: 'object', object: o } satisfies NodeData,
      };
    };
    const group = (id: string, label: string, members: DataExplorerObject[]): TreeNode => ({
      id, label, detail: formatNumber(members.length), hasChildren: true, children: members.map(objectNode), data: { kind: 'group' } satisfies NodeData,
    });

    // Objects under a group per name `of` gives (a namespace, a key prefix); those without one stay at the top
    const arranged = (of: (o: DataExplorerObject) => string | undefined, idPrefix: string) => {
      const members = new Map<string, DataExplorerObject[]>();
      const order: (DataExplorerObject | string)[] = [];
      for (const o of objects.items) {
        const name = of(o);
        const list = name ? members.get(name) : undefined;
        if (!name) order.push(o);
        else if (list) list.push(o);
        else {
          members.set(name, [o]);
          order.push(name);
        }
      }
      return { members, nodes: () => order.map(entry => (typeof entry === 'string' ? group(`${idPrefix}:${entry}`, entry, members.get(entry)!) : objectNode(entry))) };
    };

    if (kind === 'relational' && terms.namespace) {
      const byNamespace = arranged(o => o.namespace, 'ns');
      if (byNamespace.members.size > 1) {
        const names = [...byNamespace.members.keys()];
        const first = objects.items.find(o => o.namespace)?.namespace;
        const main = source.dialect === 'postgres' ? 'public' : source.dialect === 'mssql' ? 'dbo' : first;
        const ordered = [...names].sort((a, b) => Number(b === main) - Number(a === main) || a.localeCompare(b));
        if (ordered.length <= MAX_AUTO_OPEN) autoOpen.push(...ordered.map(n => `ns:${n}`));
        const isTable = (o: DataExplorerObject) => (o.subtype ?? o.type) === terms.object || o.type === 'table';
        const byKind = (a: DataExplorerObject, b: DataExplorerObject) =>
          Number(isTable(b)) - Number(isTable(a)) || (isTable(a) ? 0 : (a.subtype ?? a.type ?? '').localeCompare(b.subtype ?? b.type ?? '')) || a.label.localeCompare(b.label);
        return ordered.map(n => group(`ns:${n}`, n, [...byNamespace.members.get(n)!].sort(byKind)));
      }
    }
    if (kind === 'keyvalue') return arranged(o => keyPrefix(o.name), 'p').nodes();
    return objects.items.map(objectNode);
  })();

  const shown = new Set([...expanded, ...autoOpen.filter(id => !closed.has(id))]);

  function toggle(node: TreeNode, open: boolean) {
    setClosed(prev => {
      const next = new Set(prev);
      if (open) next.delete(node.id);
      else next.add(node.id);
      return next;
    });
    setExpanded(prev => {
      const next = new Set(prev);
      if (open) next.add(node.id);
      else next.delete(node.id);
      return next;
    });
    const data = dataOf(node);
    if (open && data?.kind === 'object' && describable) descriptions.load(source.name, data.object.name);
  }

  function activateNode(node: TreeNode) {
    const data = dataOf(node);
    if (data?.kind === 'object') activate(data.object);
    else if (data?.kind === 'group') toggle(node, !shown.has(node.id));
    else if (data?.kind === 'retry') descriptions.retry(source.name, data.object);
  }

  const actionsFor = (object: DataExplorerObject) => (
    <DropdownMenu
      items={actionItems(object)}
      label={t('tree.actionsFor', { name: object.label })}
      align="end"
      buttonClassName="px-1.5 py-0.5 rounded text-muted hover:text-text hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span aria-hidden>⋯</span>
    </DropdownMenu>
  );

  const search = (
    <SearchBox value={objects.q} onApply={objects.setQuery} label={t('tree.searchObjects', { things })} className="sm:!w-full" inputClassName="!py-1 !text-xs" />
  );
  const showTree = objects.items.length > 0;

  return (
    <div className="space-y-2 min-w-0">
      {search}
      {objects.failure ? (
        <ErrorState
          compact
          title={t('tree.objectsError', { things })}
          error={objects.failure.message || undefined}
          onRetry={objects.retry}
        />
      ) : !objects.loaded ? (
        <SkeletonList items={5} label={t('tree.loadingObjects', { things })} />
      ) : !showTree ? (
        <p className="text-xs text-subtle">{objects.q ? t('tree.noMatches', { things, q: objects.q }) : t('tree.noObjects', { things })}</p>
      ) : (
        <div aria-busy={objects.loading} className={objects.loading ? 'opacity-60' : undefined}>
          {objects.mode === 'page' && objects.total !== undefined && (
            <p className="text-[10px] text-subtle uppercase tracking-wider font-medium mb-1">
              {t('tree.objectsTotal', { count: objects.total, things: noun(t, terms.object, objects.total) })}
            </p>
          )}
          <div className="max-h-96 overflow-y-auto">
            <Tree
              label={t('tree.treeLabel', { things })}
              nodes={nodes}
              expanded={shown}
              onToggle={toggle}
              onActivate={activateNode}
              selected={selected}
              onSelect={node => {
                setSelected(node.id);
                if (dataOf(node)?.kind === 'retry') activateNode(node);
              }}
              onContextMenu={(node, point) => {
                const data = dataOf(node);
                if (data?.kind === 'object') setMenu({ object: data.object, point });
              }}
              renderActions={node => {
                const data = dataOf(node);
                return data?.kind === 'object' ? actionsFor(data.object) : null;
              }}
              actionsLabel={t('tree.actionsHint')}
            />
          </div>
        </div>
      )}
      {objects.mode === 'page' && objects.total !== undefined && (
        <Pagination
          page={objects.paging.page}
          pageSize={objects.paging.pageSize}
          total={objects.total}
          onPage={objects.paging.setPage}
          onPageSize={objects.paging.setPageSize}
          sizes={API_PAGE_SIZES}
        />
      )}
      {objects.mode === 'cursor' && objects.loaded && (objects.cursors.hasPrevious || objects.cursors.hasNext) && (
        <nav aria-label={t('tree.objectsPager', { things })} className="flex items-center justify-between gap-2 text-xs text-subtle">
          <button type="button" className={BUTTON} disabled={!objects.cursors.hasPrevious} onClick={objects.cursors.previous}>{t('tree.previous')}</button>
          <span className="tabular-nums">{t('tree.pageN', { page: objects.cursors.page })}</span>
          <button type="button" className={BUTTON} disabled={!objects.cursors.hasNext} onClick={objects.cursors.next}>{t('tree.next')}</button>
        </nav>
      )}
      <ContextMenu
        open={menu !== null}
        point={menu?.point ?? null}
        items={menu ? actionItems(menu.object) : []}
        onClose={() => setMenu(null)}
        label={t('tree.actionsMenu')}
      />
    </div>
  );
}
