import { useCallback, useState } from 'react';
import { useApi, useConsole } from '@qodalis/console-kit';
import { errorBody, getPart, isCode, updatePart } from '../api';
import { useI18n } from '../i18n';
import { useErrorText } from '../errors';
import { nameProblem } from '../partsView';
import { partAsPage } from './partEditorModel';
import type { Editor } from './useEditor';

export interface SavePartOptions {
  ed: Editor;
  /** The save went through: what the preview and the lists show may have changed. */
  onSaved: () => void;
  /** The server refused a block: show it. */
  onBlockError: (blockId: string) => void;
  /** The name is refused: show the part's form. */
  onNameError: () => void;
}

/** Saving a part (its name and document) with its revision, and what a refusal means: invalid document, a taken name, a conflict (reload or keep my edits), no permission. */
export function useSavePart({ ed, onSaved, onBlockError, onNameError }: SavePartOptions) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);

  const save = useCallback(async (revision?: number): Promise<boolean> => {
    const sent = ed.getDraft();
    const check = ed.validateNow(sent);
    const name = nameProblem(sent.title);
    if (check.invalid || name) {
      notify(t('site.editor.save.invalid', { count: check.count + (name ? 1 : 0) }), 'error');
      const first = check.errors.document.find(e => e.blockId);
      if (first?.blockId) onBlockError(first.blockId);
      else onNameError();
      return false;
    }
    setSaving(true);
    try {
      const saved = await updatePart(api, ed.page.id, { name: sent.title.trim(), document: ed.outgoing(sent).document, revision: revision ?? ed.page.revision });
      ed.applySaved(partAsPage(saved), sent);
      setConflict(false);
      notify(t('site.editor.saved'), 'success');
      onSaved();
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
      } else if (isCode(err, 'name_taken', 409)) {
        ed.setServerFields(prev => ({ ...prev, title: t('site.errors.name_taken') }));
        onNameError();
        notify(t('site.errors.name_taken'), 'error');
      } else {
        notify(`${t('site.editor.save.failed')}: ${errorText(err)}`, 'error');
      }
      return false;
    } finally {
      setSaving(false);
    }
  }, [api, ed, errorText, notify, onBlockError, onNameError, onSaved, t]);

  /** "Keep my edits": read only the latest revision number, then save on top of it. */
  const keepMine = useCallback(async () => {
    try {
      const latest = await getPart(api, ed.page.id);
      await save(latest.revision);
    } catch (err) {
      notify(`${t('site.editor.save.failed')}: ${errorText(err)}`, 'error');
    }
  }, [api, ed.page.id, errorText, notify, save, t]);

  return { save, saving, conflict, setConflict, keepMine };
}
