import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { MultiSelect, Select, type SelectGroup, type SelectItem, type SelectOption, type SelectSize, type SelectWidth } from '../components/Select';
import { errorText } from '../components/errorText';
import type { KitApi } from '../connections/api';
import messages from '../connections/messages';
import { INPUT_CLASS } from './styles';
import { useKitApi } from '../connections/useKitApi';
import { useTranslations } from '../i18n/translations';

/** An entry of `GET /config/choices/{provider}` (at most 200 per answer). */
export interface Choice {
  value: string;
  label?: string;
  description?: string;
  group?: string;
  badge?: string;
  disabled?: boolean;
}

export const CHOICES_API = '/api/v1/qcli/choices';
/** What an older server answers instead (needs `config:read`). */
export const LEGACY_CHOICES_API = '/api/v1/qcli/config/choices';

/** Beyond this many options the list is searched on the server (`?q=`) instead of in the browser. */
export const LOCAL_SEARCH_LIMIT = 20;

// Which route answered for an API object: after a 404 from the new one the older one is used straight away
const routes = new WeakMap<object, string>();

const statusOf = (e: unknown) => (e as { status?: number } | null)?.status;
const unknownProvider = (e: unknown) => JSON.stringify((e as { body?: unknown } | null)?.body ?? '').includes('unknown_choice_provider');

/** `GET /choices/{provider}?q=&<params>` (an older server: `/config/choices/{provider}`, found out once per API object). */
export async function listChoices(
  api: KitApi,
  provider: string,
  { q, params }: { q?: string; params?: Record<string, string | number | boolean> } = {},
): Promise<Choice[]> {
  const query = new URLSearchParams();
  if (q) query.set('q', q);
  for (const [key, value] of Object.entries(params ?? {})) query.set(key, String(value));
  const text = query.toString();
  const suffix = `/${encodeURIComponent(provider)}${text ? `?${text}` : ''}`;
  const read = async (base: string) => {
    const answer = await api.get<Choice[] | { items: Choice[] }>(`${base}${suffix}`);
    const list = Array.isArray(answer) ? answer : (answer?.items ?? []);
    return list.filter(c => typeof c?.value === 'string');
  };
  if (routes.get(api) === LEGACY_CHOICES_API) return read(LEGACY_CHOICES_API);
  try {
    const list = await read(CHOICES_API);
    routes.set(api, CHOICES_API);
    return list;
  } catch (e) {
    // A 404 that names an unknown provider is the new route's answer; a bare 404 is a server without the route
    if (statusOf(e) !== 404 || unknownProvider(e)) throw e;
    let list: Choice[];
    try {
      list = await read(LEGACY_CHOICES_API);
    } catch {
      throw e;
    }
    routes.set(api, LEGACY_CHOICES_API);
    return list;
  }
}

function toItems(choices: readonly Choice[]): SelectItem[] {
  const out: SelectItem[] = [];
  const groups = new Map<string, SelectOption[]>();
  for (const choice of choices) {
    const description = [choice.badge, choice.description].filter(Boolean).join(' · ') || undefined;
    const option: SelectOption = { value: choice.value, label: choice.label || choice.value, description, disabled: choice.disabled };
    if (!choice.group) {
      out.push(option);
      continue;
    }
    let group = groups.get(choice.group);
    if (!group) {
      group = [];
      groups.set(choice.group, group);
      out.push({ label: choice.group, options: group } satisfies SelectGroup);
    }
    group.push(option);
  }
  return out;
}

interface Shared {
  /** The server's choice provider (`connections`, `groups`, `time-zones`, …). */
  provider: string;
  params?: Record<string, string | number | boolean>;
  /** The list only suggests: other text can be typed and kept (patterns, names that do not exist yet). */
  allowCustom?: boolean;
  /** When the provider has nothing to offer (no permission, nothing there) the control is a plain text input, without an error. */
  fallbackToText?: boolean;
  /** Like `fallbackToText`, but only for a server that does not know the provider (404 `unknown_choice_provider`): an empty list stays a select. */
  textWhenUnknown?: boolean;
  /** What stands in for the select in that case (a text field of the caller's, say); default: a plain input. */
  textInput?: ReactNode;
  api?: KitApi;
  id?: string;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  size?: SelectSize;
  width?: SelectWidth;
  className?: string;
  name?: string;
  required?: boolean;
  onBlur?: () => void;
  'aria-describedby'?: string;
}

export type ChoiceSelectProps =
  | (Shared & { multiple?: false; value: string; onChange: (value: string) => void; clearable?: boolean })
  | (Shared & { multiple: true; value: readonly string[]; onChange: (value: string[]) => void; clearable?: boolean });

/**
 * One value, or several (`multiple`), chosen from what the server offers for a setting (`choices.provider`), so nobody has
 * to guess a name. The list is answered for the signed-in caller. Up to 20 options are filtered in the browser; with more,
 * typing asks the server (`q`). A value the list lacks is shown as it is; typed text is accepted only with `allowCustom`.
 */
export function ChoiceSelect(props: ChoiceSelectProps) {
  const { provider, params, allowCustom = false, fallbackToText = false, textWhenUnknown = false, api, placeholder, clearable = true } = props;
  const { t } = useTranslations(messages);
  const client = useKitApi(api);
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<{ key: string; choices: Choice[]; error: string | null; unknown?: boolean }>({ key: '', choices: [], error: null });
  const [serverSearch, setServerSearch] = useState(false);
  const paramsKey = JSON.stringify(params ?? {});
  const requestKey = `${provider}|${paramsKey}|${query}`;

  useEffect(() => {
    let current = true;
    listChoices(client, provider, { q: query, params: JSON.parse(paramsKey) as Record<string, string | number | boolean> }).then(
      list => {
        if (!current) return;
        setAnswer({ key: requestKey, choices: list, error: null });
        if (query === '' && list.length > LOCAL_SEARCH_LIMIT) setServerSearch(true);
      },
      e => { if (current) setAnswer(previous => ({ key: requestKey, choices: previous.choices, error: errorText(e), unknown: statusOf(e) === 404 && unknownProvider(e) })); },
    );
    return () => { current = false; };
  }, [client, provider, paramsKey, query, requestKey]);

  const { choices, error } = answer;
  const loading = answer.key !== requestKey;
  // Nothing offered at all (not a search without a match): the person types the value
  const plain = (fallbackToText && !loading && query === '' && choices.length === 0 && !serverSearch) || (textWhenUnknown && !loading && answer.unknown === true);
  const items = useMemo(() => toItems(choices), [choices]);
  const common = {
    options: items,
    id: props.id,
    label: props.label,
    name: props.name,
    required: props.required,
    placeholder: placeholder ?? t('choices.placeholder'),
    disabled: props.disabled,
    invalid: props.invalid,
    size: props.size ?? ('md' as SelectSize),
    width: props.width ?? ('full' as SelectWidth),
    className: props.className,
    onBlur: props.onBlur,
    'aria-describedby': props['aria-describedby'],
    loading,
    searchable: serverSearch || allowCustom || undefined,
    onSearch: serverSearch ? setQuery : undefined,
    onCreate: allowCustom ? (text: string) => text.trim() : undefined,
    isCreatable: allowCustom ? (text: string) => text.trim() !== '' : undefined,
  };
  if (plain) return <>{props.textInput ?? <PlainInput {...props} />}</>;
  return (
    <div className="space-y-1">
      {props.multiple ? (
        <MultiSelect {...common} value={props.value} onChange={props.onChange} clearable={clearable} />
      ) : (
        <Select {...common} value={props.value === '' ? null : props.value} onChange={props.onChange} onClear={clearable ? () => props.onChange('') : undefined} />
      )}
      {error && <p role="alert" className="text-xs text-error break-words">{t('choices.loadError')} {error}</p>}
    </div>
  );
}

/** A text input for the value (or a comma-separated list for `multiple`), what a choice select becomes when the server offers nothing. */
function PlainInput(props: ChoiceSelectProps) {
  const [typed, setTyped] = useState(() => (props.multiple ? props.value.join(', ') : ''));
  const text = props.multiple ? typed : props.value;
  return (
    <input
      id={props.id}
      name={props.name}
      type="text"
      aria-label={props.id ? undefined : props.label}
      autoComplete="off"
      spellCheck={false}
      className={INPUT_CLASS}
      value={text}
      placeholder={props.placeholder}
      disabled={props.disabled}
      required={props.required}
      aria-invalid={props.invalid || undefined}
      aria-describedby={props['aria-describedby']}
      onBlur={props.onBlur}
      onChange={e => {
        if (!props.multiple) return props.onChange(e.target.value);
        setTyped(e.target.value);
        props.onChange(e.target.value.split(',').map(x => x.trim()).filter(Boolean));
      }}
    />
  );
}
