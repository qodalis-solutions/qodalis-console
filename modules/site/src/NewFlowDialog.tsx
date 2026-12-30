import { useState } from 'react';
import { Modal, useApi, useConsole } from '@qodalis/console-kit';
import { errorBody } from './api';
import { createFlow } from './flowsApi';
import { STARTERS, starterEvent, blankDefinition, flowName, missingSteps, starterAvailable, type StarterId, type StarterTarget, type StepEntry } from './flowsView';
import { useErrorText } from './errors';
import { useI18n, type MessageKey } from './i18n';
import { BUTTON } from './ui';

type Choice = StarterId | 'blank';

/**
 * "New flow": the starters the server can build (each from steps its flows plugin has), then the blank flow. A choice creates a flow of the site
 * (a draft, turned off) and goes to the flows editor with it. `only` narrows the list to the starters named (the form editor offers the first).
 */
export default function NewFlowDialog({ target, steps, only, coveredEvents = [], onClose, onCreated }: {
  target: StarterTarget;
  steps: readonly StepEntry[];
  only?: readonly StarterId[];
  /** Events the server has a recipe for: the starters that listen to one of them are left out (the recipe asks less). */
  coveredEvents?: readonly string[];
  onClose: () => void;
  onCreated: (flowId: string) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const [busy, setBusy] = useState<Choice | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const starters = STARTERS.filter(s => (!only || only.includes(s.id)) && !coveredEvents.includes(starterEvent(s, target)));

  const make = async (choice: Choice) => {
    setBusy(choice);
    setFailure(null);
    const starter = STARTERS.find(s => s.id === choice);
    const definition = starter ? starter.build(target) : blankDefinition(target.siteId);
    const title = t(starter ? (`site.flows.starter.${starter.id}.title` as MessageKey) : 'site.flows.starter.blank.title');
    const description = t(starter ? (`site.flows.starter.${starter.id}.desc` as MessageKey) : 'site.flows.starter.blank.desc');
    // A name is `site-<kind>-<4 letters>`: a clash (a 409) is tried once more with another suffix
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const flow = await createFlow(api, { name: flowName(starter?.slug ?? 'flow'), title: target.form ? `${title}: ${target.form.name}` : title, description, definition });
        notify(t('site.flows.created', { name: title }), 'success');
        onCreated(flow.id ?? flow.name);
        return;
      } catch (err) {
        if (attempt === 0 && errorBody(err)?.status === 409) continue;
        setFailure(`${t('site.flows.createFailed')}: ${errorText(err)}`);
        break;
      }
    }
    setBusy(null);
  };

  return (
    <Modal open onClose={onClose} title={t('site.flows.newTitle')} size="md" actions={<button type="button" className={BUTTON} onClick={onClose}>{t('site.flows.cancel')}</button>}>
      <div className="space-y-3">
        <p className="text-sm text-muted">{t('site.flows.newIntro')}</p>
        <ul aria-label={t('site.flows.startersLabel')} className="space-y-2">
          {starters.map(starter => {
            const ok = starterAvailable(starter, steps);
            return (
              <li key={starter.id}>
                <button
                  type="button"
                  disabled={!ok || busy !== null}
                  onClick={() => void make(starter.id)}
                  className="w-full rounded-xl border border-border bg-surface p-3 text-left transition-colors enabled:hover:bg-control-hover disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="block text-sm font-medium text-heading">{t(`site.flows.starter.${starter.id}.title` as MessageKey)}</span>
                  <span className="block text-xs text-muted">{ok ? t(`site.flows.starter.${starter.id}.desc` as MessageKey) : t('site.flows.starterMissing', { steps: missingSteps(starter, steps).join(', ') })}</span>
                  {busy === starter.id && <span role="status" className="block text-xs text-muted">{t('site.flows.creating')}</span>}
                </button>
              </li>
            );
          })}
          {!only && (
            <li>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void make('blank')}
                className="w-full rounded-xl border border-dashed border-border p-3 text-left transition-colors enabled:hover:bg-control-hover disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="block text-sm font-medium text-heading">{t('site.flows.starter.blank.title')}</span>
                <span className="block text-xs text-muted">{t('site.flows.starter.blank.desc')}</span>
                {busy === 'blank' && <span role="status" className="block text-xs text-muted">{t('site.flows.creating')}</span>}
              </button>
            </li>
          )}
        </ul>
        {failure && <p role="alert" className="text-xs text-error break-words">{failure}</p>}
      </div>
    </Modal>
  );
}
