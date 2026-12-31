import { useState, type ReactNode } from 'react';
import { Select } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { Icon } from '../icons';
import { useSiteData } from '../pickers/data';
import { TextDialog } from '../TextsTab';
import type { SiteText } from '../textsApi';
import { boundText } from '../textsView';
import { BUTTON } from '../ui';

/** What a text field knows about "Use a site text": the texts, whether the field shows one (or is choosing), and what each button of it does. */
export interface BindState {
  texts: ReturnType<typeof useSiteData<'texts'>>;
  list: SiteText[];
  name: string | null;
  current: SiteText | undefined;
  /** Bound, or about to choose a text. */
  on: boolean;
  canEdit: boolean;
  toggle: (next: boolean) => void;
  choose: (name: string) => void;
  dialog: { edit: string | null } | null;
  openDialog: (edit: string | null) => void;
  closeDialog: () => void;
  /** After the dialog saved a text. */
  saved: (name: string, isNew: boolean) => void;
}

/** Calls `children` with the binding state of one text field (a `string`, `text` or `markdown` field of a block). */
export function WithBind({ siteId, value, canEdit, onChange, plainFrom, children }: {
  siteId: string;
  value: unknown;
  canEdit: boolean;
  onChange: (value: unknown) => void;
  /** What a field that stops using a text keeps: the text's value when it fits the field, else nothing. */
  plainFrom: (text: string) => string | undefined;
  children: (bind: BindState) => ReactNode;
}) {
  const texts = useSiteData('texts', siteId);
  const name = boundText(value);
  const list = texts.data ?? [];
  const current = name ? list.find(x => x.name === name) : undefined;
  // "on" before a text is picked is a local state: the document has no binding yet
  const [choosing, setChoosing] = useState(false);
  const [dialog, setDialog] = useState<{ edit: string | null } | null>(null);
  const on = name !== null || choosing;

  const bind: BindState = {
    texts, list, name, current, on, canEdit,
    toggle: next => {
      if (next) {
        setChoosing(true);
        if (list.length === 0 && canEdit) setDialog({ edit: null });
        return;
      }
      setChoosing(false);
      onChange(current ? plainFrom(current.value) : undefined);
    },
    choose: picked => {
      setChoosing(false);
      onChange({ bind: { text: picked } });
    },
    dialog,
    openDialog: edit => setDialog({ edit }),
    closeDialog: () => {
      setDialog(null);
      if (name === null && list.length === 0) setChoosing(false);
    },
    saved: (saved, isNew) => {
      setDialog(null);
      texts.refresh();
      if (isNew) {
        setChoosing(false);
        onChange({ bind: { text: saved } });
      }
    },
  };
  return <>{children(bind)}{bind.dialog && <BindDialog siteId={siteId} bind={bind} />}</>;
}

function BindDialog({ siteId, bind }: { siteId: string; bind: BindState }) {
  const edit = bind.dialog!.edit;
  return (
    <TextDialog
      siteId={siteId}
      text={edit ? bind.list.find(x => x.name === edit) ?? null : null}
      existing={bind.list.map(x => x.name)}
      onClose={bind.closeDialog}
      onSaved={saved => bind.saved(saved.name, !edit)}
    />
  );
}

/** A small icon button at the right end of a field's label row: the field then shows a text of the site. */
export function BindButton({ bind, disabled }: { bind: BindState; disabled?: boolean }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-label={t('site.texts.use')}
      aria-pressed={bind.on}
      title={t('site.texts.use')}
      disabled={disabled}
      onClick={() => bind.toggle(!bind.on)}
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted transition-colors hover:bg-control-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 ${bind.on ? 'bg-primary/15 text-primary' : ''}`}
    >
      <Icon name="texts" className="h-3.5 w-3.5" />
    </button>
  );
}

/** In place of the field's own control while it uses a text: a chip row with the text's name and value, Edit and Unbind; before one is chosen, the choice. */
export function BoundBody({ bind, id, disabled }: { bind: BindState; id: string; disabled?: boolean }) {
  const { t } = useI18n();
  const { name, current, list, texts } = bind;
  if (name !== null) {
    return (
      <div data-testid="bound-text" className="space-y-1">
        <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-control/40 px-2 py-1.5">
          <Icon name="texts" className="h-3.5 w-3.5 shrink-0 text-primary" />
          <code className="shrink-0 text-xs text-heading">{name}</code>
          <span data-testid="bound-value" title={current?.value} className="min-w-0 flex-1 truncate text-xs text-muted">{current ? current.value || t('site.texts.emptyValue') : texts.data ? t('site.texts.missing', { name }) : '…'}</span>
          {!disabled && bind.canEdit && current && <button type="button" className={`${BUTTON} !px-2 !py-0.5`} onClick={() => bind.openDialog(name)}>{t('site.texts.editText')}</button>}
          {!disabled && <button type="button" className={`${BUTTON} !px-2 !py-0.5`} onClick={() => bind.toggle(false)}>{t('site.texts.unbind')}</button>}
        </div>
        {texts.data && !current && <p role="alert" className="text-xs text-error">{t('site.texts.missing', { name })}</p>}
      </div>
    );
  }
  return (
    <div data-testid="bound-text" className="space-y-2 rounded-lg border border-border bg-control/40 p-2">
      <Select<string>
        id={id}
        size="md"
        width="full"
        label={t('site.texts.pick')}
        placeholder={texts.loading && !texts.data ? t('site.texts.loading') : t('site.texts.choose')}
        value={null}
        disabled={disabled}
        loading={texts.loading && !texts.data}
        options={list.map(x => ({ value: x.name, label: x.name }))}
        onChange={bind.choose}
      />
      {texts.error != null && !texts.data && <p role="alert" className="text-xs text-error">{t('site.texts.loadFailed')}</p>}
      {!disabled && (
        <div className="flex flex-wrap gap-2">
          {bind.canEdit && <button type="button" className={BUTTON} onClick={() => bind.openDialog(null)}>{t('site.texts.createNew')}</button>}
          <button type="button" className={BUTTON} onClick={() => bind.toggle(false)}>{t('site.texts.cancelUse')}</button>
        </div>
      )}
    </div>
  );
}
