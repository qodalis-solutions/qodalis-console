import { Select } from '@qodalis/console-kit';
import type { DataExplorerSource } from './api';
import AccessLine from './access/AccessLine';
import { hasAccess, kindOf } from './capabilities';
import { useI18n } from './i18n';
import { SourceBadges } from './ui';

export interface SourcePickerProps {
  sources: readonly DataExplorerSource[];
  /** The name of the active tab's source; one the server does not list shows nothing selected. */
  value: string;
  /** Called with the name of the source the active tab should use. */
  onChange: (name: string) => void;
  /** Opens the source's Access tab: the card shows the one-line summary of the account (sources with the `access` capability) as its link. */
  onOpenAccess?: (source: DataExplorerSource) => void;
  /** Changes at the page's Refresh: the summary is read again. */
  refreshToken?: number;
  /** Adds the "Add data source…" entry (the caller may manage sources and a source plugin is installed). */
  onAdd?: () => void;
  /** Adds the "Manage sources…" entry (the caller may manage sources). */
  onManage?: () => void;
}

const ADD_OPTION = '\u0000add';
const MANAGE_OPTION = '\u0000manage';

const KIND_GLYPH = { relational: '▦', document: '{ }', keyvalue: '⚿', search: '⌕', other: '◇' } as const;
/** The text key of a kind (`kind_other` would read as the plural form of `kind`). */
const kindKey = (source: DataExplorerSource) => (kindOf(source) === 'other' ? 'dataExplorer.kind_generic' : (`dataExplorer.kind_${kindOf(source)}` as 'dataExplorer.kind_relational'));

/** What kind of source it is, as a small mark with its name (a relational database, a key-value store, ...). */
function KindMark({ source }: { source: DataExplorerSource }) {
  const { t } = useI18n();
  const kind = kindOf(source);
  const label = t(kindKey(source));
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex items-center justify-center min-w-[1.5rem] h-6 px-1 rounded-md bg-control border border-border text-xs text-muted font-mono">
      <span aria-hidden>{KIND_GLYPH[kind]}</span>
    </span>
  );
}

/** The source of the active tab: a select of the server's sources, and the chosen source's description, badges and access note. */
export default function SourcePicker({ sources, value, onChange, onOpenAccess, refreshToken = 0, onAdd, onManage }: SourcePickerProps) {
  const { t } = useI18n();
  const source = sources.find(s => s.name === value);
  return (
    <nav aria-label={t('dataExplorer.sources')} className="space-y-2">
      <Select
        label={t('dataExplorer.source')}
        placeholder={t('dataExplorer.pickSource')}
        width="full"
        size="md"
        options={[
          ...sources.map(s => ({ value: s.name, label: s.name, description: s.description || undefined })),
          ...(onManage ? [{ value: MANAGE_OPTION, label: t('sources.pickerManage') }] : []),
          ...(onAdd ? [{ value: ADD_OPTION, label: `+ ${t('sources.pickerAdd')}` }] : []),
        ]}
        value={source ? source.name : null}
        onChange={name => (name === ADD_OPTION ? onAdd?.() : name === MANAGE_OPTION ? onManage?.() : onChange(name))}
      />
      {source && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <KindMark source={source} />
            <span className="text-xs text-subtle truncate">{t(kindKey(source))}</span>
          </div>
          {source.description && <div className="text-xs text-muted line-clamp-3">{source.description}</div>}
          <SourceBadges source={source} />
          {onOpenAccess && hasAccess(source) && <AccessLine key={source.name} source={source} token={refreshToken} onOpen={() => onOpenAccess(source)} />}
        </div>
      )}
    </nav>
  );
}
