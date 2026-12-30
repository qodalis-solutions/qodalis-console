import { useState } from 'react';
import { Select, useApi, useConsole } from '@qodalis/console-kit';
import { createPage, type LinkValue } from '../api';
import { slugFromTitle } from '../editor/draft';
import { useErrorText } from '../errors';
import { useI18n } from '../i18n';
import { BUTTON } from '../ui';
import { invalidateSiteData, useSiteData } from './data';
import { itemAddress } from './linkRules';

/** Picks the item page that a data list links its rows to. */
export interface ItemPagePickerProps {
  siteId: string;
  /** The collection of the list: only item pages of this collection are offered. Null until the list has one. */
  collection: string | null;
  /** `{ type: 'page', pageId }` or null. */
  value: LinkValue | null;
  onChange: (value: LinkValue | null) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  required?: boolean;
  /** The page being edited: an item page for the collection is created under it. Null: nothing can be created. */
  parentId?: string | null;
  /** The list links its rows to an item page (`linkTo` is `item`): a missing item page is pointed out, with "Create item page". */
  linking?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

const NONE = '';

/** A select of the site's item pages of one collection (drafts included: the live site leaves a link to an unpublished page out). */
export default function ItemPagePicker({ siteId, collection, value, onChange, label, id, disabled = false, required = false, parentId = null, linking = false, ...aria }: ItemPagePickerProps) {
  const { t } = useI18n();
  const api = useApi();
  const { hasPermission } = useConsole();
  const errorText = useErrorText();
  const pages = useSiteData('pages', siteId);
  const collections = useSiteData('collections', siteId);
  const [creating, setCreating] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const list = (pages.data ?? []).filter(p => p.kind === 'item' && collection !== null && p.itemCollection === collection);
  const pageId = value?.type === 'page' ? value.pageId : null;
  const stored = pageId !== null ? pages.data?.find(p => p.id === pageId) : undefined;
  const wrong = pageId !== null && !!pages.data && !list.some(p => p.id === pageId);
  const options = [
    ...(required ? [] : [{ value: NONE, label: t('site.picker.itempage.none') }]),
    ...list.map(p => ({ value: p.id, label: p.title || p.path, description: `${itemAddress(p.path)}${p.state === 'draft' ? ` · ${t('site.picker.link.notPublished')}` : ''}`, keywords: p.path })),
    ...(wrong ? [{ value: pageId as string, label: stored ? stored.title || stored.path : pageId as string, description: t('site.picker.itempage.invalid') }] : []),
  ];
  const waiting = pages.loading && !pages.data;

  // Under the page being edited: its item page (one per parent). Missing: say so and offer to make it.
  const children = parentId && pages.data ? pages.data.filter(p => p.parentId === parentId && p.kind === 'item') : [];
  const own = collection !== null ? children.find(p => p.itemCollection === collection) : undefined;
  const other = collection !== null ? children.find(p => p.itemCollection !== collection) : undefined;
  const collectionLabel = collection ? collections.data?.find(c => c.id === collection)?.label ?? collection : '';
  const hintFor = linking && collection !== null && parentId !== null && pages.data && !own && !wrong;
  const canCreate = !disabled && hasPermission('site:edit') && !other && !creating;
  const create = async () => {
    if (!collection || !parentId) return;
    setCreating(true);
    setFailure(null);
    try {
      const made = await createPage(api, siteId, { title: collectionLabel, slug: slugFromTitle(collectionLabel) || undefined, parentId, kind: 'item', itemCollection: collection });
      invalidateSiteData(siteId, 'pages');
      onChange({ type: 'page', pageId: made.id });
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      setCreating(false);
    }
  };
  return (
    <div className="space-y-1">
      <Select<string>
        id={id}
        size="md"
        width="full"
        searchable
        label={label}
        placeholder={waiting ? t('site.picker.itempage.loading') : t('site.picker.itempage.choose')}
        value={pageId === null ? (required ? null : NONE) : pageId}
        disabled={disabled || collection === null}
        loading={waiting}
        required={required}
        invalid={wrong || undefined}
        aria-invalid={aria['aria-invalid'] ?? (wrong || undefined)}
        aria-describedby={aria['aria-describedby']}
        options={options}
        onChange={next => onChange(next === NONE ? null : { type: 'page', pageId: next })}
      />
      {pages.error != null && !pages.data && <p role="alert" className="text-xs text-error">{t('site.picker.link.loadFailed')}</p>}
      {collection === null && !disabled && <p className="text-xs text-muted">{t('site.picker.itempage.chooseCollection')}</p>}
      {collection !== null && pages.data && list.length === 0 && !wrong && <p className="text-xs text-muted">{t('site.picker.itempage.noPages')}</p>}
      {wrong && <p role="alert" className="text-xs text-error">{t('site.picker.itempage.wrong')}</p>}
      {hintFor && (
        <div className="space-y-1 text-xs">
          <p className="text-muted">{other ? t('site.picker.itempage.otherExists', { collection: other.itemCollection ?? '' }) : t('site.picker.itempage.missing', { collection: collectionLabel })}</p>
          {!other && !disabled && (
            <button type="button" className={BUTTON} disabled={!canCreate} onClick={() => void create()}>
              {creating ? t('site.picker.itempage.creating') : t('site.picker.itempage.create')}
            </button>
          )}
          {failure && <p role="alert" className="break-words text-error">{failure}</p>}
        </div>
      )}
    </div>
  );
}
