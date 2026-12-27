import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, useConsole } from '@qodalis/console-kit';
import type { DataExplorerSource, SavedOutcome, SavedQuery, SavedQueryInput } from '../api';
import { hasParameters, parameterStyleFor } from '../capabilities';
import { useI18n } from '../i18n';
import { buildParameters, queryParameterNames } from '../parameters';
import type { Tab, TabsAction } from '../state/tabs';
import { BUTTON, PRIMARY_BUTTON } from '../ui';
import SaveDialog from './SaveDialog';
import { savedInput, type SavedStore } from './useSavedQueries';

export interface SaveFlowOptions {
  store: SavedStore;
  sources: readonly DataExplorerSource[];
  dispatch: (action: TabsAction) => void;
  /** The tab as it is now (the text may have changed since Save was pressed). */
  getTab: (id: string) => Tab | undefined;
}

/** The text a failed or odd outcome shows. */
export function outcomeMessage(outcome: SavedOutcome<unknown>, fallback: string): string {
  return outcome.kind === 'refused' || outcome.kind === 'failed' ? outcome.message || fallback : fallback;
}

/**
 * Saving a tab's query: Save on a tab that came from a saved query updates it (with the version it was read at; a newer
 * version on the server asks what to do, a deleted one offers a new query); Save on any other tab, and Save as, open
 * the form. `dialogs` holds the form and the question and is rendered once by the page.
 */
export function useSaveFlow({ store, sources, dispatch, getTab }: SaveFlowOptions) {
  const { t } = useI18n();
  const { notify } = useConsole();
  const [form, setForm] = useState<{ tab: Tab; source: DataExplorerSource; asNew: boolean } | null>(null);
  const [problem, setProblem] = useState<{ tab: Tab; source: DataExplorerSource; saved?: SavedQuery } | null>(null);
  const busy = useRef(false);
  const latest = useRef({ store, sources, getTab });
  useEffect(() => { latest.current = { store, sources, getTab }; });

  const sourceOf = (tab: Tab) => latest.current.sources.find(s => s.name === tab.source);
  const contentOf = (tab: Tab, source: DataExplorerSource): Pick<SavedQueryInput, 'query' | 'parameters'> => {
    const parameters = hasParameters(source) ? buildParameters(tab.parameters ?? [], queryParameterNames(tab.text, parameterStyleFor(source))) : undefined;
    return { query: tab.text, ...(parameters ? { parameters } : {}) };
  };

  /** The saved query as the server has it now (`GET saved-queries/{id}`; undefined when it is gone or cannot be read). */
  const fetchRecord = async (id: string): Promise<SavedQuery | undefined> => {
    const outcome = await latest.current.store.get(id);
    return outcome.kind === 'ok' ? outcome.data : undefined;
  };

  const markSaved = (tab: Tab, saved: SavedQuery, text: string, title: string) => {
    dispatch({ type: 'saved', id: tab.id, savedId: saved.id, title, text });
    notify(t('saved.saveDone', { name: saved.name }), 'success');
  };

  /** Writes the tab's text over `record` (its metadata stays). */
  async function overwrite(tab: Tab, source: DataExplorerSource, record: SavedQuery) {
    const now = latest.current.getTab(tab.id) ?? tab;
    const content = contentOf(now, source);
    const outcome = await latest.current.store.update(record.id, savedInput(record, { query: content.query, parameters: content.parameters }));
    if (outcome.kind === 'ok') markSaved(now, outcome.data, now.text, now.title);
    else if (outcome.kind === 'conflict') {
      const fresh = await fetchRecord(record.id);
      setProblem({ tab: now, source, ...(fresh ? { saved: fresh } : {}) });
    } else if (outcome.kind === 'failed' && outcome.status === 404) setProblem({ tab: now, source });
    else if (outcome.kind === 'refused' && outcome.code === 'forbidden') notify(t('saved.forbiddenSave'), 'error');
    else if (outcome.kind !== 'cancelled') notify(t('saved.saveFailed', { message: outcomeMessage(outcome, '') }), 'error');
  }

  function saveAs(tab: Tab) {
    const source = sourceOf(tab);
    if (source && tab.kind === 'query' && tab.text.trim()) setForm({ tab, source, asNew: true });
  }

  async function save(tab: Tab) {
    const source = sourceOf(tab);
    if (!source || tab.kind !== 'query' || !tab.text.trim()) return;
    if (!tab.savedId) {
      setForm({ tab, source, asNew: false });
      return;
    }
    if (busy.current) return;
    busy.current = true;
    try {
      const record = latest.current.store.known(tab.savedId) ?? await fetchRecord(tab.savedId);
      if (record) await overwrite(tab, source, record);
      else setProblem({ tab, source });
    } finally {
      busy.current = false;
    }
  }

  async function create(values: { name: string; description: string; available: 'source' | 'any'; shared: boolean }) {
    if (!form) return;
    const { tab, source } = form;
    const now = latest.current.getTab(tab.id) ?? tab;
    const input: SavedQueryInput = {
      name: values.name, description: values.description, source: values.available === 'source' ? source.name : null,
      shared: latest.current.store.canManage ? values.shared : false, ...contentOf(now, source),
    };
    const outcome = await latest.current.store.create(input, source.language);
    if (outcome.kind !== 'ok') throw new Error(outcomeMessage(outcome, t('saved.saveFailed', { message: '' })));
    markSaved(now, outcome.data, now.text, outcome.data.name);
  }

  const canShare = store.mode === 'server' && store.canManage;
  const dialogs: ReactNode = (
    <>
      {form && (
        <SaveDialog
          mode="create"
          title={form.asNew ? t('saved.saveAsTitle') : t('saved.saveTitle')}
          source={form.source}
          initial={{ name: form.tab.title }}
          canShare={canShare}
          local={store.mode === 'local'}
          onSubmit={create}
          onClose={() => setForm(null)}
        />
      )}
      {problem && (
        <Modal
          open
          onClose={() => setProblem(null)}
          title={problem.saved ? t('saved.conflictTitle') : t('saved.goneTitle')}
          size="sm"
          actions={
            <>
              <button type="button" className={BUTTON} onClick={() => setProblem(null)}>{t('saved.cancel')}</button>
              <button type="button" className={problem.saved ? BUTTON : PRIMARY_BUTTON} onClick={() => { setForm({ tab: problem.tab, source: problem.source, asNew: true }); setProblem(null); }}>
                {t('saved.saveAsNew')}
              </button>
              {problem.saved && (
                <button
                  type="button"
                  className={PRIMARY_BUTTON}
                  onClick={() => {
                    const { tab, source, saved } = problem;
                    setProblem(null);
                    if (saved) void overwrite(tab, source, saved);
                  }}
                >
                  {t('saved.overwrite')}
                </button>
              )}
            </>
          }
        >
          <p className="text-sm text-text">{t(problem.saved ? 'saved.conflictMessage' : 'saved.goneMessage', { name: problem.saved?.name ?? problem.tab.title })}</p>
        </Modal>
      )}
    </>
  );
  return { save, saveAs, dialogs };
}
