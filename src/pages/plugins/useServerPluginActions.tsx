import { useCallback, useState, type ReactNode } from 'react';
import { Spinner } from '@qodalis/console-kit';
import { useNavigate } from 'react-router';
import { errorText } from '@qodalis/console-kit';
import {
  getServerPluginPlan, installServerPlugin, removeServerPlugin, serverErrorDependencyFailure, serverPluginSettingsPath, updateServerPlugin,
} from '../../api/serverMarketplace';
import { useI18n, type MessageKey } from '../../i18n';
import type { ServerPlatform, ServerPluginPlan } from '../../types';
import ServerPluginConfirm, { type ServerActionChoice } from './ServerPluginConfirm';
import FailureNotice from './FailureNotice';
import Notice from './Notice';
import RestartNotice from './RestartNotice';
import PluginSetupWizard from './setup/PluginSetupWizard';
import { useServerPluginErrorText } from './serverPluginText';

export type ServerPluginAction = 'install' | 'update' | 'remove';

/** The server plugin an action is about: its marketplace name, title, this server's package and, when known, its publisher. */
export interface ServerActionTarget {
  name: string;
  title: string;
  package: string;
  publisher?: { name: string; verified: boolean };
  /** The version an install or update brings, when known. */
  version?: string | null;
  platform?: ServerPlatform | null;
  /** What the installed version declares it does (an update says what is new). */
  installedCapabilities?: string[];
}

const FAILED: Record<ServerPluginAction, MessageKey> = {
  install: 'serverMarketplace.installFailed',
  update: 'serverMarketplace.updateFailed',
  remove: 'serverMarketplace.removeFailed',
};
const BUSY: Record<ServerPluginAction, MessageKey> = {
  install: 'serverMarketplace.installing',
  update: 'serverMarketplace.updating',
  remove: 'serverMarketplace.removing',
};

interface ConfirmRequest {
  action: ServerPluginAction;
  target: ServerActionTarget;
  plan: ServerPluginPlan | null;
  planError: string | null;
  resolve: (choice: ServerActionChoice | null) => void;
}

/**
 * Install, update and remove of server plugins. Each reads the server's plan first ("Checking …": what comes with it,
 * what stops it; servers without plans skip it) and asks: the plugin runs code inside the server process with its full
 * rights, its publisher and package, the plan, and that the change applies after a restart. Conflicts block the
 * action; dependents of a remove (or of an update their ranges refuse) leave only "… anyway", sent as `force`. Then the request with a
 * spinner, then "Restart the server to apply" with Restart server (the restart banner follows the server's
 * `server:restart-required` event); a plugin installed with setup to do (`setup: 'pending'`) opens its setup wizard, one
 * installed without its required settings and without a wizard (`needs-configuration`) opens its settings on the Config page. Or the failure with its reason (502 unreachable, integrity mismatch, 403
 * unverified or forbidden, 400 incompatible or needs setup in code, 409 the host's own package).
 */
export function useServerPluginActions(onChanged: () => void) {
  const { t } = useI18n();
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const navigate = useNavigate();
  const reason = useServerPluginErrorText();
  const [busy, setBusy] = useState<{ name: string; action: ServerPluginAction; title: string } | null>(null);
  const [failure, setFailure] = useState<{ title: string; message: string } | null>(null);
  const [notice, setNotice] = useState<{ message: string; restart: boolean } | null>(null);
  const [wizard, setWizard] = useState<{ name: string; title: string } | null>(null);

  const execute = useCallback(async (action: ServerPluginAction, target: ServerActionTarget, choice: ServerActionChoice) => {
    const title = target.title || target.name;
    setFailure(null);
    setNotice(null);
    setBusy({ name: target.name, action, title });
    try {
      const result = action === 'install' ? await installServerPlugin(target.name, undefined, { dependencies: choice.dependencies })
        : action === 'update' ? await updateServerPlugin(target.name, undefined, { force: choice.force })
          : await removeServerPlugin(target.name, { force: choice.force });
      const version = result.version ?? target.version ?? '';
      if (action === 'update' && result.changed === false) {
        setNotice({ message: t('serverMarketplace.alreadyVersion', { title, version }), restart: false });
      } else {
        // Installed with its dependencies: they are named (the plugin itself is the last one installed)
        const others = (result.installedPlugins ?? []).filter(p => p.name !== target.name && p.name !== result.name);
        const message = action === 'install' && others.length > 0
          ? t('dependencies.didInstallWith', { title, version, plugins: others.map(p => (p.version ? `${p.name} ${p.version}` : p.name)).join(', ') })
          : action === 'install' ? t('serverMarketplace.didInstall', { title, version })
          : action === 'update' ? t('serverMarketplace.didUpdate', { title, version })
            : t('serverMarketplace.didRemove', { title });
        setNotice({ message, restart: result.restartRequired });
      }
      onChanged();
      if (action === 'install' && result.setup === 'pending') {
        // Something to set up: the wizard asks for it (and replaces the jump to the Config page below)
        setWizard({ name: result.name ?? target.name, title: result.title || title });
      } else if (action !== 'remove' && result.status === 'needs-configuration') {
        // Installed without its required settings: straight to them (it loads once they are set and the server restarts)
        navigate(serverPluginSettingsPath({ name: result.name ?? target.name, settings: result.settings }));
      }
    } catch (err) {
      setFailure({ title: t(FAILED[action], { title }), message: reason(err) });
      // Stopped part-way: the dependencies installed before the failure are on the server now
      if (serverErrorDependencyFailure(err)?.installed.length) onChanged();
    } finally {
      setBusy(null);
    }
  }, [t, reason, onChanged, navigate]);

  /** Asks (with the plan) and runs the action; true when it was confirmed. */
  const run = useCallback(async (action: ServerPluginAction, target: ServerActionTarget): Promise<boolean> => {
    setFailure(null);
    setChecking(target.title || target.name);
    let plan: ServerPluginPlan | null = null;
    let planError: string | null = null;
    try {
      plan = await getServerPluginPlan(action, target.name, action === 'remove' ? null : target.version);
    } catch (err) {
      // The server checks again when the action is sent
      planError = errorText(err);
    } finally {
      setChecking(null);
    }
    const choice = await new Promise<ServerActionChoice | null>(resolve => setRequest({ action, target, plan, planError, resolve }));
    setRequest(null);
    if (!choice) return false;
    await execute(action, target, choice);
    return true;
  }, [execute]);

  /** Opens the setup wizard of an installed plugin (Continue setup on its card). */
  const openSetup = useCallback((plugin: { name: string; title?: string }) => setWizard({ name: plugin.name, title: plugin.title || plugin.name }), []);

  const status: ReactNode = (
    <>
      {wizard && (
        <PluginSetupWizard key={wizard.name} name={wizard.name} title={wizard.title} onClose={() => { setWizard(null); onChanged(); }} />
      )}
      {request && (
        <ServerPluginConfirm
          action={request.action}
          target={request.target}
          plan={request.plan}
          planError={request.planError}
          onConfirm={choice => request.resolve(choice)}
          onCancel={() => request.resolve(null)}
        />
      )}
      {checking && (
        <div role="status" data-testid="plan-checking" className="flex items-center gap-2 text-xs text-muted">
          <Spinner />
          {t('dependencies.checking', { title: checking })}
        </div>
      )}
      {busy && (
        <div role="status" className="flex items-center gap-2 text-xs text-muted">
          <Spinner />
          {t(BUSY[busy.action], { title: busy.title })}
        </div>
      )}
      {/* The confirmation closed before the request: the failure is brought into view (it may be above the cards) */}
      {failure && <FailureNotice title={failure.title} message={failure.message} />}
      {notice && (notice.restart
        ? <RestartNotice message={notice.message} onDismiss={() => setNotice(null)} />
        : <Notice message={notice.message} onDismiss={() => setNotice(null)} />)}
    </>
  );

  return { run, busy, status, openSetup };
}
