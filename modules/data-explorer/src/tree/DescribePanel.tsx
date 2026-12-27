import { useEffect, type ReactNode } from 'react';
import { Badge, DataGrid, ErrorState, SidePanel, SkeletonList } from '@qodalis/console-kit';
import type { DataExplorerObject, DataExplorerObjectDetails, DataExplorerSource } from '../api';
import { termsOf } from '../capabilities';
import { useI18n, type Translate } from '../i18n';
import { useCellRenderer } from '../results/cells';
import { toGrid } from '../results/gridModel';
import { capitalize, nouns } from '../terms';
import { refusalText } from './refusal';
import type { Descriptions } from './useObjects';

export interface DescribePanelProps {
  source: DataExplorerSource;
  /** The object to describe; null closes the panel. */
  object: DataExplorerObject | null;
  descriptions: Descriptions;
  onClose: () => void;
}

const TH = 'text-left font-medium text-subtle px-2 py-1 whitespace-nowrap';
const TD = 'px-2 py-1 align-top';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-[10px] text-subtle uppercase tracking-wider font-medium">{title}</h3>
      {children}
    </section>
  );
}

function Details({ source, details }: { source: DataExplorerSource; details: DataExplorerObjectDetails }) {
  const { t } = useI18n();
  const cell = useCellRenderer();
  const terms = termsOf(source);
  const sample = details.sample && details.sample.rows.length > 0 ? toGrid(details.sample) : undefined;
  const keyLabel = (key: 'primary' | 'unique' | 'foreign') =>
    ({ primary: t('tree.keyPrimary'), unique: t('tree.keyUnique'), foreign: t('tree.keyForeign') })[key];
  const flag = (value: boolean | undefined) => (value === undefined ? '' : value ? t('dataExplorer.yes') : t('dataExplorer.no'));
  return (
    <div className="space-y-5 text-xs">
      {details.fields.length > 0 && (
        <Section title={capitalize(nouns(t, terms.field))}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={TH}>{t('tree.colName')}</th>
                  <th className={TH}>{t('tree.colType')}</th>
                  <th className={TH}>{t('tree.colKey')}</th>
                  <th className={TH}>{t('tree.colNullable')}</th>
                  <th className={TH}>{t('tree.colDefault')}</th>
                </tr>
              </thead>
              <tbody>
                {details.fields.map(f => (
                  <tr key={f.name} className="border-t border-border">
                    <td className={`${TD} font-mono text-text`}>
                      {f.name}
                      {f.masked && <span className="ml-1.5"><Badge variant="warning">{t('tree.masked')}</Badge></span>}
                    </td>
                    <td className={`${TD} text-muted`}>{f.type}</td>
                    <td className={TD}>
                      {f.key && <Badge variant="info">{keyLabel(f.key)}</Badge>}
                      {f.references && <span className="ml-1 text-subtle font-mono">→ {f.references.object}.{f.references.field}</span>}
                    </td>
                    <td className={`${TD} text-muted`}>{flag(f.nullable)}</td>
                    <td className={`${TD} font-mono text-muted`}>{f.default ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
      {details.indexes.length > 0 && (
        <Section title={t('tree.sectionIndexes')}>
          <ul className="space-y-1">
            {details.indexes.map(index => (
              <li key={index.name} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-mono text-text">{index.name}</span>
                <span className="font-mono text-subtle">({index.fields.join(', ')})</span>
                {index.primary && <Badge variant="info">{t('tree.keyPrimary')}</Badge>}
                {index.unique && !index.primary && <Badge variant="info">{t('tree.keyUnique')}</Badge>}
                {index.type && <Badge variant="neutral">{index.type}</Badge>}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {details.references.length > 0 && (
        <Section title={t('tree.sectionReferences')}>
          <ul className="space-y-1">
            {details.references.map((ref, i) => (
              <li key={`${ref.name ?? ''}${i}`} className="font-mono text-text break-words">
                {ref.name && <span className="text-subtle">{ref.name}: </span>}
                {ref.fields.join(', ')} → {ref.object} ({ref.referencedFields.join(', ')})
              </li>
            ))}
          </ul>
        </Section>
      )}
      {details.properties.length > 0 && (
        <Section title={t('tree.sectionProperties')}>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            {details.properties.map(p => (
              <div key={p.name} className="contents">
                <dt className="text-subtle">{p.name}</dt>
                <dd className="font-mono text-text break-words">{p.value}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
      {sample && (
        <Section title={t('tree.sectionSample')}>
          <div className="h-48 border border-border rounded-lg overflow-hidden">
            <DataGrid columns={sample.columns} rows={sample.rows} renderCell={cell} label={t('tree.sectionSample')} emptyMessage={t('tree.noRows')} />
          </div>
        </Section>
      )}
    </div>
  );
}

function Body({ source, object, descriptions, t }: { source: DataExplorerSource; object: DataExplorerObject; descriptions: Descriptions; t: Translate }) {
  const description = descriptions.get(source.name, object.name);
  if (!description || description.status === 'loading') return <SkeletonList items={6} label={t('tree.describeLoading')} />;
  if (description.status === 'failed') {
    const refusal = refusalText(t, source, description.failure);
    return (
      <ErrorState
        compact
        title={refusal ?? t('tree.describeError')}
        error={refusal ? undefined : description.failure.message || undefined}
        onRetry={refusal ? undefined : () => descriptions.retry(source.name, object.name)}
      />
    );
  }
  return <Details source={source} details={description.details} />;
}

/**
 * The side panel of an object's details: its fields, indexes, references, properties and a sample of rows (each section
 * only when it has something). The details come from the session cache the tree fills; a refusal of the server has its own text.
 */
export default function DescribePanel({ source, object, descriptions, onClose }: DescribePanelProps) {
  const { t } = useI18n();
  const name = object?.name;
  const { load } = descriptions;
  useEffect(() => {
    if (name) load(source.name, name);
  }, [load, source.name, name]);
  return (
    <SidePanel open={object !== null} onClose={onClose} title={object?.label ?? ''} width="lg">
      {object && <Body source={source} object={object} descriptions={descriptions} t={t} />}
    </SidePanel>
  );
}
