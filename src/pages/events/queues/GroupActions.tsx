import { useEffect, useRef, useState, type ReactNode } from 'react';
import Modal from '../../../components/Modal';
import { discardAllDead, pauseGroup, purgeGroup, replayAllDead, resumeGroup, type DeadBatch, type EventGroup } from '../../../api/events';
import { useI18n } from '../../../i18n';
import { refusalText } from './model';
import { StateBadge } from './StateBadge';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const DANGER = 'px-3 py-1.5 text-xs rounded-lg bg-error text-on-primary hover:opacity-90 transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const PRIMARY = 'px-3 py-1.5 text-xs rounded-lg bg-primary text-on-primary hover:bg-primary-hover transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

type Action = 'pause' | 'resume' | 'purge' | 'replay' | 'discard';

/**
 * The actions of one group (contract 28.3): Pause (the dialog says what a pause does here) and Resume, Purge, Replay all and Discard all of the
 * dead letters. Each asks first, names the group and the count; a system group needs its name typed (the Console then sends `confirm=<group>`).
 * Replay and Discard call again while the server says `more`, with progress and Stop. Only with `events:operate` are there buttons.
 */
export default function GroupActions({ group, canOperate, onChanged }: { group: EventGroup; canOperate: boolean; onChanged: () => void }) {
  const { t } = useI18n();
  const [action, setAction] = useState<Action | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ text: string; warn?: boolean } | null>(null);
  const stopped = useRef(false);
  // Leaving the page ends a Replay all / Discard all run (no Stop button is left to end it)
  useEffect(() => () => { stopped.current = true; }, []);
  const name = group.group;
  const paused = group.state === 'paused';

  const open = (next: Action) => { setAction(next); setTyped(''); setError(null); setProgress(null); stopped.current = false; };
  const close = () => { if (!busy) setAction(null); };
  const confirmed = !group.system || typed === name;

  const purgeBlock = !group.purge ? t('eventsQueues.purgeNotAllowed', { group: name }) : group.pending === 0 ? t('eventsQueues.purgeNothing', { group: name }) : null;
  const replayBlock = group.dead === 0 ? t('eventsQueues.deadNone', { group: name }) : null;

  const run = async () => {
    if (!action) return;
    setBusy(true);
    setError(null);
    const confirm = !!group.system;
    try {
      if (action === 'pause' || action === 'resume') {
        await (action === 'pause' ? pauseGroup(name, confirm) : resumeGroup(name, confirm));
        // A pause shows as the banner below (with what it does and that a restart ends it); a resume says so
        setNotice(action === 'resume' ? { text: t('eventsQueues.resumedDone', { group: name }) } : null);
      } else if (action === 'purge') {
        const done = await purgeGroup(name, confirm);
        setNotice({ text: t('eventsQueues.purgeDone', { count: done.purged, group: name }) });
      } else {
        // The server does a batch at a time: ask again while it says `more`, until the person stops it. The run's `before` (the time
        // the first answer gives) goes back on every repeat, so the repeats only handle the dead letters that existed when it began.
        const send = action === 'replay' ? replayAllDead : discardAllDead;
        let total = 0;
        let calls = 0;
        let before: string | undefined;
        let more = false;
        setProgress(0);
        do {
          const batch: DeadBatch = await send(name, confirm, before);
          if (calls++ === 0) before = batch.before;
          total += batch.count;
          more = batch.more && batch.count > 0;
          setProgress(total);
        } while (more && !stopped.current);
        setNotice({ text: more ? t('eventsQueues.stoppedAfter', { count: total }) : t(action === 'replay' ? 'eventsQueues.replayDone' : 'eventsQueues.discardDone', { count: total, group: name }), warn: more });
      }
      setAction(null);
    } catch (err) {
      setError(refusalText(err, t as never));
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  const dialog: Record<Action, { title: string; body: ReactNode; confirm: string; danger?: boolean }> = {
    pause: {
      title: t('eventsQueues.pauseTitle', { group: name }),
      body: <><p>{t('eventsQueues.pauseBody', { group: name, pending: group.pending })}</p>{group.pauseEffect && <p className="text-warning">{t('eventsQueues.pauseEffect', { effect: group.pauseEffect })}</p>}{!group.durable && <p className="text-muted">{t('eventsQueues.pausedNotDurable', { group: name })}</p>}</>,
      confirm: t('eventsQueues.pause'),
    },
    resume: { title: t('eventsQueues.resumeTitle', { group: name }), body: <p>{t('eventsQueues.resumeBody', { group: name, pending: group.pending })}</p>, confirm: t('eventsQueues.resume') },
    purge: { title: t('eventsQueues.purgeTitle', { group: name }), body: <p>{t('eventsQueues.purgeBody', { group: name, count: group.pending })}</p>, confirm: t('eventsQueues.purge'), danger: true },
    replay: { title: t('eventsQueues.replayTitle', { group: name }), body: <p>{t('eventsQueues.replayBody', { group: name, count: group.dead })}</p>, confirm: t('eventsQueues.replayAll') },
    discard: { title: t('eventsQueues.discardTitle', { group: name }), body: <p>{t('eventsQueues.discardBody', { group: name, count: group.dead })}</p>, confirm: t('eventsQueues.discardAll'), danger: true },
  };
  const current = action ? dialog[action] : null;
  const looping = (action === 'replay' || action === 'discard') && progress !== null;

  return (
    <section aria-label={t('eventsQueues.actions')} className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-heading mr-auto">{t('eventsQueues.actions')}</h3>
        <StateBadge state={group.state} />
      </div>
      {paused && (
        <div role="note" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning space-y-1">
          <p>{t('eventsQueues.pausedBanner', { group: name })}</p>
          {group.pauseEffect && <p>{t('eventsQueues.pauseEffect', { effect: group.pauseEffect })}</p>}
          {!group.durable && <p>{t('eventsQueues.pausedNotDurable', { group: name })}</p>}
        </div>
      )}
      {notice && <div role="status" className={`rounded-lg border px-3 py-2 text-xs ${notice.warn ? 'border-warning/40 bg-warning/10 text-warning' : 'border-info/30 bg-info/[0.06] text-info'}`}>{notice.text}</div>}
      {canOperate ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={BUTTON} onClick={() => open(paused ? 'resume' : 'pause')}>{t(paused ? 'eventsQueues.resume' : 'eventsQueues.pause')}</button>
            <button type="button" className={`${BUTTON} text-error`} disabled={!!purgeBlock} aria-describedby={purgeBlock ? 'purge-why' : undefined} onClick={() => open('purge')}>{t('eventsQueues.purge')}</button>
            <button type="button" className={BUTTON} disabled={!!replayBlock} aria-describedby={replayBlock ? 'dead-why' : undefined} onClick={() => open('replay')}>{t('eventsQueues.replayAll')}</button>
            <button type="button" className={`${BUTTON} text-error`} disabled={!!replayBlock} aria-describedby={replayBlock ? 'dead-why' : undefined} onClick={() => open('discard')}>{t('eventsQueues.discardAll')}</button>
          </div>
          {(purgeBlock || replayBlock) && (
            <ul className="space-y-0.5 text-[11px] text-subtle">
              {purgeBlock && <li id="purge-why">{purgeBlock}</li>}
              {replayBlock && <li id="dead-why">{replayBlock}</li>}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted">{t('eventsQueues.needOperate')}</p>
      )}
      {current && (
        <Modal
          open
          onClose={close}
          size="md"
          title={current.title}
          closeOnBackdrop={!busy}
          closeOnEscape={!busy}
          actions={looping && busy
            ? <button type="button" className={BUTTON} onClick={() => { stopped.current = true; }}>{t('eventsQueues.stop')}</button>
            : <><button type="button" className={BUTTON} disabled={busy} onClick={close}>{t('eventsQueues.cancel')}</button><button type="button" className={current.danger ? DANGER : PRIMARY} disabled={busy || !confirmed} onClick={() => void run()}>{current.confirm}</button></>}
        >
          <div className="space-y-3 text-sm text-text">
            {current.body}
            {group.system && (
              <label className="block space-y-1">
                <span className="text-xs text-muted">{t('eventsQueues.typeToConfirm', { group: name })}</span>
                <input type="text" value={typed} onChange={e => setTyped(e.target.value)} disabled={busy} autoComplete="off" spellCheck={false} aria-label={t('eventsQueues.typeLabel')} placeholder={name} className="w-full text-xs font-mono bg-field border border-field-border text-text rounded px-2 py-1.5 focus:outline-none focus:border-primary" />
              </label>
            )}
            {looping && <p role="status" className="text-xs text-info">{t(action === 'replay' ? 'eventsQueues.progressReplay' : 'eventsQueues.progressDiscard', { count: progress ?? 0 })}</p>}
            {error && <p role="alert" className="text-xs text-error break-words">{error}</p>}
          </div>
        </Modal>
      )}
    </section>
  );
}
