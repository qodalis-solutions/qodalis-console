import { useId, useMemo, useState } from 'react';
import { Select } from '@qodalis/console-kit';
import type { LinkValue } from '../api';
import { useI18n } from '../i18n';
import ActionSummary from '../ActionSummary';
import RecipeDialog, { type RecipeEdit } from '../RecipeDialog';
import { useActionTarget } from '../editor/actionTarget';
import { INPUT } from '../ui';
import { buttonLabelFor } from '../actionsView';
import DataFieldPicker from './DataFieldPicker';
import { useSiteData } from './data';
import { addressProblem } from './linkRules';

/** Picks a link: a page of the site or an address. */
export interface LinkPickerProps {
  siteId: string;
  /** `{ type: 'page', pageId }`, `{ type: 'url', url }` or null (no link). */
  value: LinkValue | null;
  onChange: (value: LinkValue | null) => void;
  label: string;
  id?: string;
  /** The path of the field in the block's settings (`primaryLink`, `items[1].link`): where "Do something" attaches the action. */
  fieldPath?: string;
  /** The button of a data list's row (`rowAction`): the collection whose fields the action's values may come from (`undefined`: not a row button). */
  rowCollection?: string | null;
  disabled?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

type Kind = 'none' | 'page' | 'url' | 'action';
const kindOf = (value: LinkValue | null): Kind => (value ? value.type : 'none');
const sameLink = (a: LinkValue | null, b: LinkValue | null) => JSON.stringify(a) === JSON.stringify(b);

/**
 * A Type select (None, Page, Address) and, by it, a searchable list of the site's pages (drafts too: the live site leaves
 * a link to an unpublished page out) or a text box for the address, checked with the engine's rules. It emits `null` until
 * the link is complete (no page chosen, empty address); a typed address that is not valid is emitted as it is, with its error shown.
 */
export default function LinkPicker({ siteId, value, onChange, label, id, fieldPath, rowCollection, disabled = false, ...aria }: LinkPickerProps) {
  const { t } = useI18n();
  const target = useActionTarget();
  const [doing, setDoing] = useState<{ edit?: RecipeEdit } | null>(null);
  const [rev, setRev] = useState(0);
  // "Do something" is offered where the link sits in a block of a page (not in a menu) and the field is known
  const canAct = !!target && !!fieldPath;
  const pages = useSiteData('pages', siteId);
  const [kind, setKind] = useState<Kind>(kindOf(value));
  const [seen, setSeen] = useState<LinkValue | null>(value);
  const [address, setAddress] = useState(value?.type === 'url' ? value.url : '');
  const errorId = useId();

  // A link set from outside (another block selected, an undo) wins over what was typed; null from outside keeps the half-made link
  if (!sameLink(seen, value)) {
    setSeen(value);
    if (value) {
      setKind(value.type);
      if (value.type === 'url') setAddress(value.url);
    } else if (seen) {
      setKind('none');
      setAddress('');
    }
  }

  const emit = (next: LinkValue | null) => {
    setSeen(next);
    onChange(next);
  };

  const options = useMemo(
    () =>
      (pages.data ?? []).map(p => ({
        value: p.id,
        label: p.title || p.path,
        description: p.state === 'draft' ? `${p.path} · ${t('site.picker.link.notPublished')}` : p.path,
        keywords: p.path,
      })),
    [pages.data, t],
  );
  const pageId = value?.type === 'page' ? value.pageId : null;
  const page = pageId ? pages.data?.find(p => p.id === pageId) : undefined;
  const problem = kind === 'url' && address !== '' ? addressProblem(address) : null;
  const message = problem === 'long' ? t('site.picker.link.addressLong') : problem ? t('site.picker.link.addressInvalid') : null;

  return (
    <div role="group" aria-label={label} className="space-y-2">
      <Select<Kind>
        id={id}
        size="md"
        width="full"
        label={t('site.picker.link.type')}
        value={kind}
        disabled={disabled}
        aria-invalid={aria['aria-invalid']}
        aria-describedby={kind === 'none' ? aria['aria-describedby'] : undefined}
        onChange={next => {
          if (next === kind) return;
          setKind(next);
          if (next === 'none') emit(null);
          else if (next === 'page') emit(null);
          // a button that starts nothing yet is a placeholder: the page shows it disabled, so the layout does not jump while the person chooses
          else if (next === 'action') emit({ type: 'action', placeholder: (label || t('site.actions.buttonWord')).slice(0, 80) });
          else emit(address !== '' ? { type: 'url', url: address } : null);
        }}
        options={[
          { value: 'none', label: t('site.picker.link.none') },
          { value: 'page', label: t('site.picker.link.page') },
          { value: 'url', label: t('site.picker.link.address') },
          ...(canAct || kind === 'action' ? [{ value: 'action' as const, label: t('site.picker.link.action') }] : []),
        ]}
      />
      {kind === 'action' && !canAct && value?.type === 'action' && (
        <p data-testid="link-action" className="text-xs text-muted">{t('site.picker.link.actionOf', { name: 'actionId' in value ? value.actionId : value.placeholder })}</p>
      )}
      {kind === 'action' && canAct && (
        <div className="space-y-2">
          {value?.type === 'action' && 'actionId' in value ? (
            <ActionSummary key={rev} siteId={siteId} actionId={value.actionId} editable={!disabled} onChange={() => setDoing({})} onEdit={a => setDoing({ edit: { actionId: a.id, automationKey: `action:${a.id}`, recipeId: a.recipe!.id, params: a.recipe!.params, confirm: a.confirm, success: a.success } })}>
              {a => rowCollection !== undefined && (a.fields ?? []).length > 0 && value?.type === 'action' && 'actionId' in value ? (
                <fieldset className="space-y-2" aria-label={t('site.actions.rowValues')}>
                  <legend className="text-xs text-muted">{t('site.actions.rowValues')}</legend>
                  {(a.fields ?? []).map(f => {
                    const current = (value.values as Record<string, unknown> | undefined)?.[f.name];
                    const field = current && typeof current === 'object' && (current as { from?: string }).from === 'row' ? (current as { field: string }).field : null;
                    return (
                      <DataFieldPicker
                        key={f.name}
                        siteId={siteId}
                        collection={rowCollection}
                        label={t('site.actions.rowValue', { name: f.name })}
                        value={field}
                        disabled={disabled}
                        onChange={name => {
                          const values = { ...((value.values as Record<string, unknown> | undefined) ?? {}) };
                          if (name) values[f.name] = { from: 'row', field: name };
                          else delete values[f.name];
                          emit({ ...value, ...(Object.keys(values).length > 0 ? { values } : { values: undefined }) } as unknown as LinkValue);
                        }}
                      />
                    );
                  })}
                </fieldset>
              ) : null}
            </ActionSummary>
          ) : (
            <>
              {value?.type === 'action' && 'placeholder' in value && <p className="text-xs text-muted">{t('site.actions.placeholder', { name: value.placeholder })}</p>}
              <button type="button" className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover rounded-lg disabled:opacity-60" disabled={disabled} onClick={() => setDoing({})}>{t('site.actions.choose')}</button>
            </>
          )}
        </div>
      )}
      {doing && target && fieldPath && (
        <RecipeDialog
          siteId={siteId}
          target={{ kind: 'button', pageId: target.pageId, blockId: target.blockId, field: fieldPath }}
          named={{ label: buttonLabelFor(target.settings, fieldPath), pageTitle: pages.data?.find(p => p.id === target.pageId)?.title ?? '' }}
          edit={doing.edit}
          onClose={() => setDoing(null)}
          onDone={answer => {
            setDoing(null);
            if (answer?.link) emit(answer.link as LinkValue);
            else setRev(n => n + 1);
          }}
        />
      )}
      {kind === 'page' && (
        <>
          <Select<string>
            size="md"
            width="full"
            searchable
            label={t('site.picker.link.pageLabel')}
            placeholder={pages.loading && !pages.data ? t('site.picker.link.loading') : t('site.picker.link.choosePage')}
            value={pageId}
            disabled={disabled}
            loading={pages.loading && !pages.data}
            aria-invalid={aria['aria-invalid']}
            aria-describedby={aria['aria-describedby']}
            options={options}
            onChange={next => emit({ type: 'page', pageId: next })}
          />
          {pages.error != null && !pages.data && <p role="alert" className="text-xs text-error">{t('site.picker.link.loadFailed')}</p>}
          {page && page.state === 'draft' && <p className="text-xs text-warning">{t('site.picker.link.draftNote')}</p>}
          {pageId && pages.data && !page && <p role="alert" className="text-xs text-error">{t('site.picker.link.pageMissing')}</p>}
          {pages.data && pages.data.length === 0 && <p className="text-xs text-muted">{t('site.picker.link.noPages')}</p>}
        </>
      )}
      {kind === 'url' && (
        <>
          <input
            type="text"
            inputMode="url"
            aria-label={t('site.picker.link.addressLabel')}
            placeholder={t('site.picker.link.addressPlaceholder')}
            value={address}
            disabled={disabled}
            aria-invalid={aria['aria-invalid'] || message !== null || undefined}
            aria-describedby={[message ? errorId : undefined, aria['aria-describedby']].filter(Boolean).join(' ') || undefined}
            onChange={e => {
              setAddress(e.target.value);
              emit(e.target.value === '' ? null : { type: 'url', url: e.target.value });
            }}
            className={INPUT}
            autoComplete="off"
            spellCheck={false}
          />
          {message ? <p id={errorId} role="alert" className="text-xs text-error">{message}</p> : <p className="text-xs text-subtle">{t('site.picker.link.addressHint')}</p>}
        </>
      )}
    </div>
  );
}
