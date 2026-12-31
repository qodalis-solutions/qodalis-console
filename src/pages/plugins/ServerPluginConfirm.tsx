import { useRef, type ReactNode } from 'react';
import { Modal, useKitText } from '@qodalis/console-kit';
import { useI18n, type MessageKey } from '../../i18n';
import type { ServerPluginPlan } from '../../types';
import { planBlock, useConflictText, useRangeText } from './dependencyText';
import { CAPABILITIES, CapabilityList, newCapabilities } from './PluginCapabilities';
import type { ServerActionTarget, ServerPluginAction } from './useServerPluginActions';

/** How the confirmed action runs: `force` past the dependents, `dependencies` installed with it (plan known). */
export interface ServerActionChoice {
  force?: boolean;
  dependencies?: boolean;
}

const CONFIRM: Record<ServerPluginAction, MessageKey> = {
  install: 'serverMarketplace.confirmInstall',
  update: 'serverMarketplace.confirmUpdate',
  remove: 'serverMarketplace.confirmRemove',
};
const LABEL: Record<ServerPluginAction, MessageKey> = {
  install: 'marketplace.install',
  update: 'marketplace.update',
  remove: 'marketplace.remove',
};

const BUTTON = 'px-3 py-1.5 text-sm sm:text-xs rounded-lg transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5 '
  + 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

function PlanList({ title, testId, tone = 'default', children }: { title: string; testId: string; tone?: 'default' | 'error' | 'warning'; children: ReactNode }) {
  const look = tone === 'error' ? 'border-error/30 bg-error/[0.06]' : tone === 'warning' ? 'border-warning/30 bg-warning/[0.06]' : 'border-border bg-control';
  const heading = tone === 'error' ? 'text-error' : tone === 'warning' ? 'text-warning' : 'text-heading';
  return (
    <section data-testid={testId} className={`rounded-lg border px-3 py-2 space-y-1 ${look}`}>
      <h4 className={`text-xs font-semibold ${heading}`}>{title}</h4>
      <ul className="space-y-1 text-xs">{children}</ul>
    </section>
  );
}

const Name = ({ children }: { children: ReactNode }) => <span className="font-mono text-text break-all">{children}</span>;

/** The plan's parts that matter for the action: what comes with it, what is already here, what stops it. */
export function PlanDetails({ action, plan }: { action: ServerPluginAction; plan: ServerPluginPlan }) {
  const { t } = useI18n();
  const rangeText = useRangeText();
  const conflictText = useConflictText();
  const required = (by?: string[]) => (by && by.length > 0 ? <span className="text-subtle"> · {t('dependencies.requiredByNames', { names: by.join(', ') })}</span> : null);
  const block = planBlock(action, plan);
  return (
    <div className="space-y-2" data-testid="dependency-plan">
      {plan.conflicts.length > 0 && (
        <PlanList title={t(block === 'force' ? 'dependencies.conflictsForceTitle' : 'dependencies.conflictsTitle')} testId="plan-conflicts"
          tone={block === 'force' ? 'warning' : 'error'}>
          {plan.conflicts.map(c => (
            <li key={`${c.id}:${c.reason}`}>
              <span className="text-text">{conflictText(c)}</span>{required(c.requiredBy)}
              {c.message && <span className="block text-[11px] text-muted">{c.message}</span>}
            </li>
          ))}
          {block === 'blocked' && <li className="text-muted pt-1">{t(action === 'install' ? 'dependencies.conflictsInstallHint' : 'dependencies.conflictsUpdateHint')}</li>}
        </PlanList>
      )}
      {action === 'remove' && plan.dependents.length > 0 && (
        <PlanList title={t('dependencies.removeDependentsTitle')} testId="plan-dependents" tone="warning">
          {plan.dependents.map(d => (
            <li key={d.name}>
              <Name>{d.name}</Name>{d.version && <span className="text-subtle"> v{d.version}</span>}
              {d.range && <span className="text-subtle"> · {t('dependencies.needsRange', { range: rangeText(d.range) })}</span>}
            </li>
          ))}
          <li className="text-muted pt-1">{t('dependencies.removeDependentsHint')}</li>
        </PlanList>
      )}
      {plan.install.length > 0 && (
        <PlanList title={t('dependencies.planInstall')} testId="plan-install">
          {plan.install.map(i => (
            <li key={i.name}>
              <Name>{i.name}</Name>{i.version && <span className="text-subtle"> v{i.version}</span>}{required(i.requiredBy)}
            </li>
          ))}
        </PlanList>
      )}
      {plan.update.length > 0 && (
        <PlanList title={t('dependencies.planUpdate')} testId="plan-update">
          {plan.update.map(i => (
            <li key={i.name}>
              <Name>{i.name}</Name>
              <span className="text-subtle"> {i.from ? `v${i.from} → ` : ''}{i.version ? `v${i.version}` : ''}</span>{required(i.requiredBy)}
            </li>
          ))}
        </PlanList>
      )}
      {action !== 'remove' && plan.dependents.length > 0 && (
        <PlanList title={t('dependencies.requiredByTitle')} testId="plan-dependents">
          {plan.dependents.map(d => (
            <li key={d.name}>
              <Name>{d.name}</Name>
              {d.range && <span className="text-subtle"> · {t('dependencies.needsRange', { range: rangeText(d.range) })}</span>}
            </li>
          ))}
        </PlanList>
      )}
      {plan.satisfied.length > 0 && (
        <PlanList title={t('dependencies.planSatisfied')} testId="plan-satisfied">
          {plan.satisfied.map(s => (
            <li key={s.name}>
              <Name>{s.name}</Name>{s.version && <span className="text-subtle"> v{s.version}</span>}
              <span className="text-subtle"> · {t('dependencies.needsRange', { range: rangeText(s.range) })}</span>
            </li>
          ))}
        </PlanList>
      )}
      {plan.capabilities.length > 0 && (
        <PlanList title={t('dependencies.planCapabilities')} testId="plan-capabilities">
          {plan.capabilities.map(c => (
            <li key={c.capability}>
              <Name>{c.capability}</Name>
              <span className="text-subtle"> · {c.providedBy.length > 0 ? t('dependencies.providedBy', { plugins: c.providedBy.join(', ') }) : t('dependencies.noProvider')}</span>
            </li>
          ))}
        </PlanList>
      )}
      {plan.optional.length > 0 && (
        <PlanList title={t('dependencies.planOptional')} testId="plan-optional">
          {plan.optional.map(o => (
            <li key={o.name}>
              <Name>{o.name}</Name>
              <span className="text-subtle"> · {o.installed ? t('dependencies.optionalPresent') : t('dependencies.optionalAbsent')}</span>
            </li>
          ))}
        </PlanList>
      )}
    </div>
  );
}

/**
 * The confirmation of a server plugin install, update or remove: the risk, publisher and package, then the server's
 * plan (what is installed or updated with it, what is already here, what stops it). A conflict disables the action
 * and says why; a remove with dependents, or an update their ranges do not accept, offers only "… anyway" (force).
 * Without a plan (older servers) it asks as before.
 */
export default function ServerPluginConfirm({ action, target, plan, planError, onConfirm, onCancel }: {
  action: ServerPluginAction;
  target: ServerActionTarget;
  plan: ServerPluginPlan | null;
  /** The plan could not be read (not a server without plans): the action stays possible, the server checks it. */
  planError?: string | null;
  onConfirm: (choice: ServerActionChoice) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const kit = useKitText();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const title = target.title || target.name;
  const publisher = target.publisher?.name || '—';
  const block = planBlock(action, plan);
  const dependencies = plan && action === 'install' ? { dependencies: true } : {};
  const declared = plan?.plugin.capabilities;
  const fresh = action === 'update' ? newCapabilities(target.installedCapabilities, declared) : [];
  const hasPlan = !!plan && (plan.install.length + plan.update.length + plan.satisfied.length + plan.capabilities.length
    + plan.optional.length + plan.conflicts.length + plan.dependents.length) > 0;

  return (
    <Modal
      open
      onClose={onCancel}
      title={t(CONFIRM[action], { title })}
      size={hasPlan || (action !== 'remove' && (declared?.length ?? 0) > 0) ? 'md' : 'sm'}
      showClose={false}
      initialFocus={cancelRef}
      actions={<>
        <button ref={cancelRef} type="button" onClick={onCancel} className={`${BUTTON} bg-control hover:bg-control-hover text-text`}>
          {kit.t('confirmCancel')}
        </button>
        {block === 'force' ? (
          <button type="button" onClick={() => onConfirm({ force: true })} className={`${BUTTON} bg-error/20 hover:bg-error/30 text-error`}>
            {t(action === 'remove' ? 'dependencies.removeAnyway' : 'dependencies.updateAnyway')}
          </button>
        ) : (
          <button
            type="button"
            disabled={block === 'blocked'}
            aria-describedby={block === 'blocked' ? 'plan-blocked-reason' : undefined}
            onClick={() => onConfirm(dependencies)}
            className={`${BUTTON} bg-error/20 hover:bg-error/30 text-error disabled:cursor-not-allowed`}
          >
            {t(LABEL[action])}
          </button>
        )}
      </>}
    >
      <div className="space-y-2" data-testid="server-plugin-confirm">
        {action === 'remove' ? (
          <p>{t('serverMarketplace.confirmRemoveMessage', { package: target.package })}</p>
        ) : (
          <>
            <p className="text-warning">{t('serverMarketplace.confirmRisk')}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-subtle">{t('serverMarketplace.publisher')}</dt>
              <dd className="text-text">
                {publisher}
                {target.publisher && !target.publisher.verified && ` (${t('marketplace.unverified')})`}
              </dd>
              <dt className="text-subtle">{t('serverMarketplace.package')}</dt>
              <dd className="font-mono text-text break-all">
                {target.package}{target.version ? `@${target.version}` : ''}
              </dd>
            </dl>
          </>
        )}
        {action !== 'remove' && fresh.length > 0 && (
          <section data-testid="capabilities-new" className="rounded-lg border border-warning/30 bg-warning/[0.06] px-3 py-2 text-xs text-warning">
            <span className="font-semibold">{t('capabilities.newInVersion')}</span>{' '}
            {fresh.map(id => t(CAPABILITIES[id].key).replace(/^./, c => c.toLowerCase())).join('; ')}
          </section>
        )}
        {action !== 'remove' && <CapabilityList ids={declared} />}
        {plan && hasPlan && <PlanDetails action={action} plan={plan} />}
        {block === 'blocked' && (
          <p id="plan-blocked-reason" role="alert" className="text-xs text-error">
            {t(action === 'install' ? 'dependencies.installBlocked' : 'dependencies.updateBlocked', { title })}
          </p>
        )}
        {planError && <p data-testid="plan-error" className="text-xs text-muted">{t('dependencies.planFailed', { message: planError })}</p>}
        <p className="text-xs text-muted">{t('serverMarketplace.confirmRestart')}</p>
      </div>
    </Modal>
  );
}
