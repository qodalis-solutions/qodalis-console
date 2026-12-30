import { useCallback, useState } from 'react';
import { useApi, useConsole } from '@qodalis/console-kit';
import { errorBody, getPage, isCode, updatePage, type Page } from '../api';
import { useI18n } from '../i18n';
import { useErrorText, useFieldErrorText } from '../errors';
import type { Editor } from './useEditor';

export interface SaveOptions {
  ed: Editor;
  /** A save changed what the preview shows (the bundle is read again). */
  onSaved: (page: Page) => void;
  /** The server refused a field of the page form (`title`, `slug`): show the form. */
  onFieldError: (field: string) => void;
  /** The server refused a block: show it. */
  onBlockError: (blockId: string) => void;
}

/** Saving the page with its revision, and what a refusal means: invalid document, a field, or a conflict (reload or keep my edits). */
export function useSavePage({ ed, onSaved, onFieldError, onBlockError }: SaveOptions) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const fieldText = useFieldErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);

  const save = useCallback(async (revision?: number): Promise<boolean> => {
    const sent = ed.getDraft();
    const check = ed.validateNow(sent);
    if (check.invalid) {
      notify(t('site.editor.save.invalid', { count: check.count }), 'error');
      const first = check.errors.document.find(e => e.blockId);
      if (first?.blockId) onBlockError(first.blockId);
      else onFieldError(check.errors.title ? 'title' : 'slug');
      return false;
    }
    setSaving(true);
    try {
      const saved = await updatePage(api, ed.page.id, ed.body(revision ?? ed.page.revision, sent));
      ed.applySaved(saved, sent);
      setConflict(false);
      notify(t('site.editor.saved'), 'success');
      onSaved(saved);
      return true;
    } catch (err) {
      const body = errorBody(err);
      if (isCode(err, 'conflict', 409)) {
        setConflict(true);
      } else if (body?.status === 400 && body.code === 'invalid_document' && body.errors?.length) {
        ed.setServerDoc(body.errors);
        notify(t('site.editor.save.invalid', { count: body.errors.length }), 'error');
        const first = body.errors.find(e => e.blockId);
        if (first?.blockId) onBlockError(first.blockId);
      } else if (body && (body.field || isCode(err, 'address_taken', 409))) {
        const field = body.field ?? 'slug';
        ed.setServerFields(prev => ({ ...prev, [field]: fieldText(err) }));
        onFieldError(field);
        notify(fieldText(err), 'error');
      } else {
        notify(`${t('site.editor.save.failed')}: ${errorText(err)}`, 'error');
      }
      return false;
    } finally {
      setSaving(false);
    }
  }, [api, ed, errorText, fieldText, notify, onBlockError, onFieldError, onSaved, t]);

  /** "Keep my edits": read only the latest revision number, then save on top of it. */
  const keepMine = useCallback(async () => {
    try {
      const latest = await getPage(api, ed.page.id);
      await save(latest.revision);
    } catch (err) {
      notify(`${t('site.editor.save.failed')}: ${errorText(err)}`, 'error');
    }
  }, [api, ed.page.id, errorText, notify, save, t]);

  return { save, saving, conflict, setConflict, keepMine };
}
