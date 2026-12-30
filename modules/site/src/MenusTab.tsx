import { useState } from 'react';
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import {
  Badge, DataTable, EmptyState, ErrorState, FormDialog, FormField, Pagination, SkeletonTable, SkeletonText, SubmitButton,
  custom, maxLength, required, useApi, useAsync, useClampPage, useConfirm, useConsole, useForm, useQueryPaging,
} from '@qodalis/console-kit';
import { API, createMenu, deleteMenu, enc, errorBody, getMenus, isCode, updateMenu, type Menu } from './api';
import { useI18n } from './i18n';
import { useErrorText } from './errors';
import {
  MAX_LABEL, MAX_MENU_ITEMS, MAX_NAME, addItem, canAdd, canIndent, canMoveDown, canMoveUp, countItems, indent, itemName, menuUse, moveDown, moveUp, outdent,
  removeItem, reorder, toEditItems, toMenuItems, validateMenu, type EditItem, type ItemPath, type LabelProblem, type LinkProblem,
} from './menusView';
import LinkPicker from './pickers/LinkPicker';
import type { TabProps } from './SitePanel';
import { ACTIONS_COL, BUTTON, Check, INPUT, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from './ui';

/** The Menus tab (`?tab=menus`): the site's menus, and (`?menu=<id>`) the items editor of one. */
export default function MenusTab(props: TabProps) {
  const id = props.params.get('menu');
  return id ? <MenuEditor key={id} {...props} menuId={id} /> : <MenuList {...props} />;
}

function MenuList({ site, can, go }: TabProps) {
  const { t, formatDate } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging();
  const list = useAsync(() => getMenus(api, site.id, { page: paging.page + 1, size: paging.pageSize }), [api, site.id, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [creating, setCreating] = useState(false);

  const remove = (menu: Menu) =>
    void confirm({
      title: t('site.menus.deleteTitle', { name: menu.name }),
      message: t('site.menus.deleteMessage'),
      confirmLabel: t('site.menus.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteMenu(api, menu.id);
          notify(t('site.menus.deleted', { name: menu.name }), 'success');
          void list.refresh();
        } catch (err) {
          notify(isCode(err, 'in_use', 409) ? t('site.menus.inUseDelete') : errorText(err), 'error');
          throw err;
        }
      },
    });

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={4} label={t('site.menus.loading')} />;
  if (!list.data) return <ErrorState title={t('site.menus.loadFailed')} error={list.error} onRetry={list.refetch} />;

  const badges = (menu: Menu) =>
    menuUse(site, menu).map(use => <Badge key={use} variant="info">{t(use === 'header' ? 'site.menus.useHeader' : 'site.menus.useFooter')}</Badge>);

  return (
    <div className="space-y-3">
      <Toolbar>
        {can.edit && <button type="button" className={PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('site.menus.new')}</button>}
        <p className="text-xs text-muted">{t('site.menus.hint')}</p>
      </Toolbar>
      <DataTable
        data={list.data.items}
        keyExtractor={m => m.id}
        emptyMessage={<EmptyState message={t('site.menus.empty')} detail={can.edit ? t('site.menus.emptyHint') : undefined} />}
        columns={[
          {
            key: 'name',
            header: t('site.menus.name'),
            render: m => (
              <div className="min-w-0">
                <button type="button" className="font-medium text-heading hover:underline text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded" onClick={() => go({ menu: m.id })}>
                  <Trunc text={m.name} max="max-w-[16rem] xl:max-w-[26rem]" />
                </button>
                <MobileMeta>
                  <span>{t('site.menus.count', { count: countItems(toEditItems(m.items)) })}</span>
                  {badges(m)}
                </MobileMeta>
              </div>
            ),
          },
          { key: 'items', header: t('site.menus.items'), className: 'hidden sm:table-cell', render: m => <span className="text-xs text-muted whitespace-nowrap">{t('site.menus.count', { count: countItems(toEditItems(m.items)) })}</span> },
          { key: 'use', header: t('site.menus.usedAs'), className: 'hidden sm:table-cell', render: m => <div className="flex gap-1">{badges(m)}</div> },
          { key: 'updated', header: t('site.menus.updated'), className: 'hidden md:table-cell', render: m => <span className="text-xs text-muted whitespace-nowrap">{formatDate(m.updatedAt)}</span> },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: m => (
              <RowActions
                label={t('site.menus.actionsFor', { name: m.name })}
                items={[
                  { key: 'edit', label: can.edit ? t('site.menus.edit') : t('site.menus.view'), ariaLabel: `${can.edit ? t('site.menus.edit') : t('site.menus.view')} ${m.name}`, onClick: () => go({ menu: m.id }) },
                  ...(can.edit ? [{ key: 'rm', label: t('site.menus.delete'), ariaLabel: `${t('site.menus.delete')} ${m.name}`, tone: 'danger' as const, onClick: () => remove(m) }] : []),
                ]}
              />
            ),
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {creating && <NewMenuDialog siteId={site.id} onClose={() => setCreating(false)} onCreated={menu => { setCreating(false); go({ menu: menu.id }); }} />}
      {dialog}
    </div>
  );
}

function NewMenuDialog({ siteId, onClose, onCreated }: { siteId: string; onClose: () => void; onCreated: (menu: Menu) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const form = useForm({ initial: { name: '' }, rules: { name: [required(), maxLength(MAX_NAME)] } });
  return (
    <FormDialog
      title={t('site.menus.newTitle')}
      form={form}
      onClose={onClose}
      labels={{ name: t('site.menus.name') }}
      submitLabel={t('site.menus.create')}
      onSubmit={async v => onCreated(await createMenu(api, siteId, { name: v.name.trim(), items: [] }))}
    >
      <FormField form={form} name="name" label={t('site.menus.name')} required>
        {p => <input {...p} className={INPUT} autoFocus autoComplete="off" />}
      </FormField>
    </FormDialog>
  );
}

// ------------------------------------------------------------------------------------------------ the editor

function MenuEditor({ site, can, go, menuId }: TabProps & { menuId: string }) {
  const { t } = useI18n();
  const api = useApi();
  const loaded = useAsync(() => api.get<Menu>(`${API}/menus/${enc(menuId)}`), [api, menuId]);
  const [saves, setSaves] = useState(0);
  const back = () => go({ menu: undefined });
  if (loaded.loading && !loaded.data) return <SkeletonText lines={4} label={t('site.menus.loading')} />;
  if (!loaded.data) {
    return (
      <div className="space-y-3">
        <ErrorState title={t('site.menus.loadFailed')} error={loaded.error} onRetry={loaded.refetch} />
        <button type="button" className={BUTTON} onClick={back}>{t('site.menus.back')}</button>
      </div>
    );
  }
  return <MenuForm key={`${loaded.data.updatedAt}:${saves}`} menu={loaded.data} site={site} can={can} onBack={back} onSaved={() => void loaded.refresh().then(() => setSaves(n => n + 1))} onDeleted={back} />;
}

type MenuValues = {
  name: string;
  items: EditItem[];
};

function MenuForm({ menu, site, can, onBack, onSaved, onDeleted }: { menu: Menu; site: TabProps['site']; can: TabProps['can']; onBack: () => void; onSaved: () => void; onDeleted: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const uses = menuUse(site, menu);
  const readOnly = !can.edit || (uses.length > 0 && !can.design);
  const form = useForm<MenuValues>({
    initial: { name: menu.name, items: toEditItems(menu.items) },
    rules: {
      name: [required(), maxLength(MAX_NAME)],
      items: custom<EditItem[]>(items => {
        const problems = validateMenu('x', items);
        return problems.tooMany ? t('site.menus.tooMany', { max: MAX_MENU_ITEMS }) : Object.keys(problems.items).length > 0 ? t('site.menus.fixItems') : null;
      }),
    },
  });
  const { items } = form.values;
  const problems = validateMenu(form.values.name, items);
  const setItems = (next: EditItem[]) => form.setValue('items', next);

  const save = async (values: MenuValues) => {
    try {
      await updateMenu(api, menu.id, { name: values.name.trim(), items: toMenuItems(values.items) });
    } catch (err) {
      if (errorBody(err)?.status === 403) throw Object.assign(new Error(t('site.menus.needsDesign')), { cause: err });
      throw err;
    }
    notify(t('site.menus.saved', { name: values.name.trim() }), 'success');
    onSaved();
  };

  const remove = () =>
    void confirm({
      title: t('site.menus.deleteTitle', { name: menu.name }),
      message: t('site.menus.deleteMessage'),
      confirmLabel: t('site.menus.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteMenu(api, menu.id);
          notify(t('site.menus.deleted', { name: menu.name }), 'success');
          onDeleted();
        } catch (err) {
          notify(isCode(err, 'in_use', 409) ? t('site.menus.inUseDelete') : errorText(err), 'error');
          throw err;
        }
      },
    });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) setItems(reorder(items, String(active.id), String(over.id)));
  };

  const update = (path: ItemPath, patch: Partial<EditItem>) =>
    setItems(items.map((item, i) => (i !== path[0] ? item : path.length === 1 ? { ...item, ...patch } : { ...item, children: item.children.map((c, j) => (j === path[1] ? { ...c, ...patch } : c)) })));

  const total = countItems(items);
  const row = (item: EditItem, path: ItemPath, position: number) => (
    <ItemRow
      key={item.key}
      item={item}
      path={path}
      position={position}
      siteId={site.id}
      readOnly={readOnly}
      canUp={canMoveUp(items, path)}
      canDown={canMoveDown(items, path)}
      canIndent={path.length === 1 && canIndent(items, path[0])}
      canOutdent={path.length === 2}
      canAddChild={path.length === 1 && canAdd(items)}
      problems={problems.items[item.key]}
      onChange={patch => update(path, patch)}
      onUp={() => setItems(moveUp(items, path))}
      onDown={() => setItems(moveDown(items, path))}
      onIndent={() => path.length === 1 && setItems(indent(items, path[0]))}
      onOutdent={() => path.length === 2 && setItems(outdent(items, path))}
      onRemove={() => setItems(removeItem(items, path))}
      onAddChild={() => path.length === 1 && setItems(addItem(items, path[0]))}
    >
      {item.children.length > 0 && (
        <SortableContext items={item.children.map(c => c.key)} strategy={verticalListSortingStrategy}>
          <ol aria-label={t('site.menus.subItemsOf', { name: itemName(item, path, place => t('site.menus.itemPlace', { place })) })} className="mt-2 space-y-2 border-l border-border pl-3">
            {item.children.map((child, j) => row(child, [path[0], j], j + 1))}
          </ol>
        </SortableContext>
      )}
    </ItemRow>
  );

  return (
    <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} onClick={onBack}>{t('site.menus.back')}</button>
        <h2 className="text-base font-semibold text-heading mr-auto min-w-0 truncate">{menu.name}</h2>
        {uses.map(use => <Badge key={use} variant="info">{t(use === 'header' ? 'site.menus.useHeader' : 'site.menus.useFooter')}</Badge>)}
        {can.edit && <button type="button" className={BUTTON} onClick={remove}>{t('site.menus.delete')}</button>}
        {!readOnly && <SubmitButton form={form} labels={{ name: t('site.menus.name'), items: t('site.menus.itemsLabel') }} requireDirty>{t('site.menus.save')}</SubmitButton>}
      </div>
      {!can.edit && <p role="status" className="text-xs text-muted">{t('site.menus.readOnly')}</p>}
      {can.edit && readOnly && <p role="status" className="text-xs text-warning">{t('site.menus.readOnlyInUse')}</p>}
      <FormField form={form} name="name" label={t('site.menus.name')} required className="max-w-md">
        {p => <input {...p} className={INPUT} disabled={readOnly} maxLength={MAX_NAME * 2} autoComplete="off" />}
      </FormField>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-heading">{t('site.menus.itemsLabel')}</h3>
          <span className={`text-xs ${problems.tooMany ? 'text-error' : 'text-muted'}`}>{t('site.menus.limit', { count: total, max: MAX_MENU_ITEMS })}</span>
        </div>
        {items.length === 0 ? (
          <EmptyState message={t('site.menus.noItems')} detail={!readOnly ? t('site.menus.noItemsHint') : undefined} />
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={items.map(i => i.key)} strategy={verticalListSortingStrategy}>
              <ol aria-label={t('site.menus.itemsLabel')} className="space-y-2">
                {items.map((item, i) => row(item, [i], i + 1))}
              </ol>
            </SortableContext>
          </DndContext>
        )}
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={BUTTON} disabled={!canAdd(items)} onClick={() => setItems(addItem(items))}>{t('site.menus.addItem')}</button>
            {!canAdd(items) && <span className="text-xs text-muted">{t('site.menus.tooMany', { max: MAX_MENU_ITEMS })}</span>}
          </div>
        )}
      </div>
      {form.submitError && <p role="alert" className="text-xs text-error break-words">{form.submitError}</p>}
      {dialog}
    </form>
  );
}

const labelText = (t: ReturnType<typeof useI18n>['t'], problem: LabelProblem) => (problem === 'long' ? t('site.menus.labelLong', { max: MAX_LABEL }) : t('site.menus.labelRequired'));
const linkText = (t: ReturnType<typeof useI18n>['t'], problem: LinkProblem) => (problem === 'page' ? t('site.menus.linkPage') : problem === 'required' ? t('site.menus.linkRequired') : t('site.menus.linkInvalid'));

function ItemRow({ item, path, position, siteId, readOnly, canUp, canDown, canIndent: indentable, canOutdent, canAddChild, problems, onChange, onUp, onDown, onIndent, onOutdent, onRemove, onAddChild, children }: {
  item: EditItem;
  path: ItemPath;
  position: number;
  siteId: string;
  readOnly: boolean;
  canUp: boolean;
  canDown: boolean;
  canIndent: boolean;
  canOutdent: boolean;
  canAddChild: boolean;
  problems?: { label?: LabelProblem; link?: LinkProblem };
  onChange: (patch: Partial<EditItem>) => void;
  onUp: () => void;
  onDown: () => void;
  onIndent: () => void;
  onOutdent: () => void;
  onRemove: () => void;
  onAddChild: () => void;
  children?: React.ReactNode;
}) {
  const { t } = useI18n();
  const [touched, setTouched] = useState(false);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.key, disabled: readOnly });
  const name = itemName(item, path, place => t('site.menus.itemPlace', { place }));
  const labelId = `${item.key}-label`;
  const showLabel = problems?.label && (touched || item.label !== '');
  const showLink = (problems?.link === 'required' || problems?.link === 'page') && touched;
  const btn = `${BUTTON} !px-2`;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)` : undefined, transition, opacity: isDragging ? 0.5 : undefined }}
      className="rounded-xl border border-border bg-surface p-3"
    >
      <div className="flex flex-wrap items-start gap-3">
        {!readOnly && (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={t('site.menus.drag', { name })}
            title={t('site.menus.drag', { name })}
            className="mt-6 cursor-grab touch-none rounded px-1 text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            <span aria-hidden>⠿</span>
          </button>
        )}
        <div className="min-w-[12rem] flex-1 space-y-1 text-xs">
          <label htmlFor={labelId} className="block text-muted">{t('site.menus.itemLabel')} <span aria-hidden>*</span></label>
          <input
            id={labelId}
            value={item.label}
            disabled={readOnly}
            aria-invalid={showLabel ? true : undefined}
            onChange={e => { setTouched(true); onChange({ label: e.target.value }); }}
            onBlur={() => setTouched(true)}
            className={INPUT}
            autoComplete="off"
          />
          {showLabel && problems?.label && <p role="alert" className="text-error">{labelText(t, problems.label)}</p>}
        </div>
        <div className="min-w-[14rem] flex-[2] space-y-1 text-xs">
          <span className="block text-muted">{t('site.menus.itemLink')} <span aria-hidden>*</span></span>
          <LinkPicker siteId={siteId} label={t('site.menus.linkOf', { name })} value={item.link} onChange={link => { onChange({ link }); setTouched(true); }} disabled={readOnly} aria-invalid={showLink ? true : undefined} />
          {showLink && problems?.link && <p role="alert" className="text-error">{linkText(t, problems.link)}</p>}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Check label={t('site.menus.newTab')} checked={item.newTab} disabled={readOnly} onChange={on => onChange({ newTab: on })} />
        {!readOnly && (
          <div role="group" aria-label={t('site.menus.actionsOf', { name })} className="ml-auto flex flex-wrap gap-1">
            <button type="button" className={btn} disabled={!canUp} onClick={onUp} aria-label={t('site.menus.up', { name })} title={t('site.menus.up', { name })}>↑</button>
            <button type="button" className={btn} disabled={!canDown} onClick={onDown} aria-label={t('site.menus.down', { name })} title={t('site.menus.down', { name })}>↓</button>
            {path.length === 1 && <button type="button" className={btn} disabled={!indentable} onClick={onIndent} aria-label={t('site.menus.indent', { name })} title={indentable ? t('site.menus.indent', { name }) : t('site.menus.indentWhy')}>→</button>}
            {canOutdent && <button type="button" className={btn} onClick={onOutdent} aria-label={t('site.menus.outdent', { name })} title={t('site.menus.outdent', { name })}>←</button>}
            {path.length === 1 && <button type="button" className={btn} disabled={!canAddChild} onClick={onAddChild}>{t('site.menus.addChild')}<span className="sr-only"> {name}</span></button>}
            <button type="button" className={btn} onClick={onRemove} aria-label={t('site.menus.remove', { name })} title={t('site.menus.remove', { name })}>✕</button>
          </div>
        )}
      </div>
      <span className="sr-only">{t('site.menus.position', { position })}</span>
      {children}
    </li>
  );
}
