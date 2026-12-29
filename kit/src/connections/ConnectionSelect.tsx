import { useEffect, useMemo, useState } from 'react';
import { Select, type SelectOption, type SelectSize, type SelectWidth } from '../components/Select';
import { errorText } from '../components/errorText';
import { useTranslations } from '../i18n/translations';
import { listConnectionChoices, loadConnectionTypes, type KitApi } from './api';
import { ConnectionDialog } from './ConnectionDialog';
import messages from './messages';
import type { Connection, ConnectionChoice, ConnectionType } from './types';
import { useCan, useKitApi } from './useKitApi';

/** The value of "None": the setting explicitly has no connection (only offered when `optional`). */
export const NO_CONNECTION = 'none';

const DEFAULT_OPTION = '\u0000default';
const NEW_OPTION = '\u0000new';

export interface ConnectionSelectProps {
  /** `''`: the default of the kind; `none` (with `optional`): no connection; else a connection's name. */
  value: string;
  onChange: (value: string) => void;
  /** The kind of connection wanted (`sql`, `redis`, …). */
  kind?: string;
  /** Only these types (ids). */
  types?: readonly string[];
  /** Offers "None". */
  optional?: boolean;
  /** How the plugin words "None" (e.g. "None (in memory)"); the translated "None" without it. */
  noneLabel?: string;
  /** Offers "Default (name)" (default true); without it the empty value shows the placeholder, for a field that must name a connection. */
  allowDefault?: boolean;
  /** Offers "New connection…" (default: the caller holds `connections:write`). */
  allowCreate?: boolean;
  api?: KitApi;
  id?: string;
  label?: string;
  disabled?: boolean;
  invalid?: boolean;
  size?: SelectSize;
  width?: SelectWidth;
  className?: string;
  onBlur?: () => void;
  'aria-describedby'?: string;
}

/**
 * A picker of the server's connections: "Default (main)" first (or "Default: none yet"), "None" when optional, each
 * connection with its type and last test result, and "New connection…" for who may write them, which opens the dialog
 * and selects what it saved.
 */
export function ConnectionSelect({ value, onChange, kind, types, optional = false, noneLabel, allowDefault = true, allowCreate, api, id, label, disabled, invalid, size = 'md', width = 'full', className, onBlur, ...rest }: ConnectionSelectProps) {
  const { t } = useTranslations(messages);
  const client = useKitApi(api);
  const canCreate = useCan('connections:write', allowCreate);
  const [typeList, setTypeList] = useState<ConnectionType[]>([]);
  const [answer, setAnswer] = useState<{ key: string; choices: ConnectionChoice[]; error: string | null }>({ key: '', choices: [], error: null });
  const [creating, setCreating] = useState(false);
  // Bumped after a connection was created, to ask again
  const [round, setRound] = useState(0);
  const typesKey = (types ?? []).join(',');
  const requestKey = `${kind ?? ''}|${typesKey}|${round}`;

  useEffect(() => {
    let current = true;
    listConnectionChoices(client, { kind, types: typesKey ? typesKey.split(',') : undefined }).then(
      list => { if (current) setAnswer({ key: requestKey, choices: list, error: null }); },
      e => { if (current) setAnswer(previous => ({ key: requestKey, choices: previous.choices, error: errorText(e) })); },
    );
    return () => { current = false; };
  }, [client, kind, typesKey, requestKey]);
  const { choices, error } = answer;
  const loading = answer.key !== requestKey;
  // The type names are a nicety: without them the ids show
  useEffect(() => {
    let current = true;
    loadConnectionTypes(client).then(list => { if (current) setTypeList(list); }, () => {});
    return () => { current = false; };
  }, [client]);

  const options = useMemo(() => {
    const names = new Map(typeList.map(type => [type.id, type.title]));
    const defaultName = choices.find(choice => choice.isDefault)?.name;
    const out: SelectOption[] = allowDefault
      ? [{ value: DEFAULT_OPTION, label: defaultName ? t('connections.selectDefault', { name: defaultName }) : t('connections.selectDefaultNone') }]
      : [];
    if (optional) out.push({ value: NO_CONNECTION, label: noneLabel || t('connections.selectNone') });
    for (const choice of choices) {
      const test = choice.lastTest ? (choice.lastTest.ok ? t('connections.lastTestOk') : t('connections.lastTestFailed')) : '';
      out.push({
        value: choice.name,
        label: choice.name,
        description: [names.get(choice.type) ?? choice.type, test, choice.description].filter(Boolean).join(' · '),
        icon: choice.lastTest ? <span aria-hidden className={`inline-block w-2 h-2 rounded-full ${choice.lastTest.ok ? 'bg-success' : 'bg-error'}`} /> : undefined,
      });
    }
    if (canCreate) out.push({ value: NEW_OPTION, label: t('connections.selectNew') });
    return out;
  }, [choices, typeList, optional, noneLabel, allowDefault, canCreate, t]);

  const selected = value === '' ? (allowDefault ? DEFAULT_OPTION : null) : value;
  const saved = (connection: Connection) => {
    setCreating(false);
    setRound(n => n + 1);
    onChange(connection.name);
  };
  return (
    <>
      <Select
        {...rest}
        id={id}
        label={label}
        size={size}
        width={width}
        className={className}
        options={options}
        value={selected}
        placeholder={t('connections.selectPlaceholder')}
        disabled={disabled}
        invalid={invalid}
        loading={loading}
        onBlur={onBlur}
        onChange={next => {
          if (next === NEW_OPTION) setCreating(true);
          else onChange(next === DEFAULT_OPTION ? '' : next);
        }}
      />
      {error && <p role="alert" className="mt-1 text-xs text-error break-words">{t('connections.selectError')} {error}</p>}
      {creating && <ConnectionDialog open api={client} kind={kind} types={types} onSaved={saved} onClose={() => setCreating(false)} />}
    </>
  );
}
