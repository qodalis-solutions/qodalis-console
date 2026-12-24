import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '../extension/defineExtension';
import { pageOrSlice } from '../extension/localPage';
import { useUserOptions } from '../hooks/useUserOptions';
import { useKitText } from '../i18n/text';
import { INPUT_CLASS } from '../form/styles';
import { PermissionSelect } from './PermissionSelect';
import { MultiSelect, type SelectOption } from './Select';

/** Who may act (spec section 7c): users (ids or names), groups and a permission, in any combination; each text may be a template. */
export interface Actors {
  users?: string[];
  groups?: string[];
  permission?: string;
}

/** The users plugin's groups (`GET /api/v1/qcli/groups`). */
export const GROUPS_PATH = '/api/v1/qcli/groups';

/** The groups of the users plugin as options; `available` is false without the plugin (or the permission). */
function useGroupOptions(): { available: boolean; loading: boolean; options: SelectOption[] } {
  const api = useApi();
  const [state, setState] = useState<{ available: boolean; loading: boolean; options: SelectOption[] }>({ available: true, loading: true, options: [] });
  const live = useRef(true);
  const load = useCallback(() => {
    api.get<unknown>(`${GROUPS_PATH}?page=1&size=100`, { quiet: true }).then(
      answer => {
        if (!live.current) return;
        const rows = pageOrSlice<{ name?: string; description?: string }>(answer, 1, 100, (a: { items?: { name?: string }[] }) => a?.items ?? []).items;
        setState({ available: true, loading: false, options: rows.filter(g => typeof g?.name === 'string' && g.name).map(g => ({ value: g.name as string, label: g.name as string, description: g.description || undefined })) });
      },
      () => live.current && setState({ available: false, loading: false, options: [] }),
    );
  }, [api]);
  useEffect(() => {
    live.current = true;
    load();
    return () => { live.current = false; };
  }, [load]);
  return state;
}

const clean = (list: string[]) => list.map(s => s.trim()).filter(Boolean);

/**
 * Picks the actors of a task or the people who may start a flow: users and groups as searchable multi-selects loaded from
 * the users plugin (free text where there is none, and always: a name or a `{{ template }}` can be typed), and one
 * permission from the catalog or a template. Inside an extension only. Empty parts are left out of the value.
 */
export function ActorsPicker({ value, onChange, disabled = false, label }: { value: Actors | undefined; onChange: (next: Actors | undefined) => void; disabled?: boolean; label?: string }) {
  const { t } = useKitText();
  const users = useUserOptions();
  const groups = useGroupOptions();
  const current = value ?? {};
  const permission = current.permission ?? '';
  const [template, setTemplate] = useState(() => permission.includes('{{'));
  const emit = (patch: Partial<Actors>) => {
    const next: Actors = { ...current, ...patch };
    const out: Actors = {};
    if (next.users && clean(next.users).length) out.users = clean(next.users);
    if (next.groups && clean(next.groups).length) out.groups = clean(next.groups);
    if (next.permission && next.permission.trim()) out.permission = next.permission.trim();
    onChange(Object.keys(out).length === 0 ? undefined : out);
  };
  const name = (part: string) => (label ? `${label}: ${part}` : part);
  return (
    <div className="space-y-3" role="group" aria-label={label}>
      <div className="space-y-1">
        <div className="text-xs text-muted">{t('actorsUsers')}</div>
        <MultiSelect<string>
          label={name(t('actorsUsers'))}
          size="md"
          width="full"
          searchable
          disabled={disabled}
          placeholder={t('actorsUsersPlaceholder')}
          options={users.options}
          loading={users.loading}
          onSearch={users.onSearch}
          value={current.users ?? []}
          onChange={users => emit({ users })}
          onCreate={text => text.trim()}
          isCreatable={text => text.trim() !== ''}
        />
      </div>
      <div className="space-y-1">
        <div className="text-xs text-muted">{t('actorsGroups')}</div>
        <MultiSelect<string>
          label={name(t('actorsGroups'))}
          size="md"
          width="full"
          searchable
          disabled={disabled}
          placeholder={t('actorsGroupsPlaceholder')}
          options={groups.options}
          loading={groups.loading}
          value={current.groups ?? []}
          onChange={groups => emit({ groups })}
          onCreate={text => text.trim()}
          isCreatable={text => text.trim() !== ''}
        />
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs text-muted">{t('actorsPermission')}</div>
          <button type="button" disabled={disabled} className="text-xs text-primary hover:underline disabled:opacity-60" onClick={() => setTemplate(on => !on)}>{template ? t('actorsTemplateOff') : t('actorsTemplateOn')}</button>
        </div>
        {template ? (
          <input type="text" aria-label={name(t('actorsPermission'))} className={`${INPUT_CLASS} font-mono`} disabled={disabled} autoComplete="off" spellCheck={false} value={permission} placeholder="{{ trigger.input.permission }}" onChange={e => emit({ permission: e.target.value })} />
        ) : (
          <PermissionSelect label={name(t('actorsPermission'))} size="md" width="full" disabled={disabled} value={permission || null} onChange={permission => emit({ permission })} />
        )}
      </div>
    </div>
  );
}
