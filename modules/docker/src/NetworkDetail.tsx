import { useState } from 'react';
import { Badge, ErrorState, useAsync, useConfirm } from '@qodalis/console-kit';
import { connectNetwork, disconnectNetwork, getContainers, getNetwork } from './api';
import { useAction, useApi, useDocker, type Go } from './DockerContext';
import { NONE } from './format';
import { useI18n, type MessageKey } from './i18n';
import { networkRules } from './rules';
import { BUTTON, CARD, INPUT, KeyValue, LINK, PRIMARY_BUTTON } from './ui';

/** A network's details: driver, scope, subnets, the attached containers (disconnect) and a control to connect another. */
export default function NetworkDetail({ id, go, onClose, onChanged }: { id: string; go?: Go; onClose: () => void; onChanged: () => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const detail = useAsync(() => getNetwork(api, id, host), [api, id, host]);
  // Containers to offer for "Connect": only when the viewer can connect
  const all = useAsync(() => (can.admin ? getContainers(api, host, { all: true }) : Promise.resolve(null)), [api, host, can.admin]);
  const { confirm, dialog } = useConfirm();
  const { busy, run } = useAction();
  const [container, setContainer] = useState('');
  const [alias, setAlias] = useState('');
  const network = detail.data?.network;
  const attached = detail.data?.containers ?? [];

  const candidates = (all.data?.containers ?? []).filter(c => !attached.some(a => a.id === c.id));
  const rules = network ? networkRules(network, attached.length) : undefined;
  const why = (rule?: { why?: { key: string; params?: Record<string, string | number> } }) => (rule?.why ? t(rule.why.key as MessageKey, rule.why.params) : undefined);

  const changed = () => {
    detail.refresh();
    onChanged();
  };

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = candidates.find(c => c.id === container);
    if (!network || !target) return;
    const aliases = alias.split(',').map(a => a.trim()).filter(Boolean);
    if (await run('connect', () => connectNetwork(api, network.id, { container: target.id, ...(aliases.length ? { aliases } : {}) }, host), t('docker.lst.connected', { container: target.name, network: network.name }))) {
      setContainer('');
      setAlias('');
      changed();
    }
  };

  const disconnect = (c: { id: string; name: string }) =>
    void confirm({
      title: t('docker.lst.disconnectTitle', { container: c.name }),
      message: t('docker.lst.disconnectMessage', { network: network?.name ?? '' }),
      confirmLabel: t('docker.lst.disconnect'),
      tone: 'danger',
      onConfirm: async () => {
        if (network && (await run(`disconnect:${c.id}`, () => disconnectNetwork(api, network.id, { container: c.id }, host), t('docker.lst.disconnected', { container: c.name, network: network.name })))) changed();
      },
    });

  return (
    <section aria-label={t('docker.lst.details', { name: network?.name ?? id })} className={`${CARD} p-4 space-y-3 min-w-0`}>
      <div className="flex items-center gap-2">
        <h3 className="font-medium text-heading truncate min-w-0" title={network?.name}>{network?.name ?? id}</h3>
        <button type="button" className={`${BUTTON} ml-auto`} onClick={onClose}>{t('docker.lst.close')}</button>
      </div>
      {!network ? (
        detail.error ? <ErrorState compact title={t('docker.loadFailed')} error={detail.error} onRetry={detail.refetch} /> : <p className="text-sm text-muted">{t('docker.loading')}</p>
      ) : (
        <>
          <KeyValue
            items={[
              [t('docker.col.driver'), network.driver],
              [t('docker.col.scope'), network.scope],
              [t('docker.col.subnets'), <span key="s" className="font-mono text-xs">{network.subnets.join(', ') || NONE}</span>],
              [t('docker.internal'), network.internal ? <Badge key="i" variant="neutral">{t('docker.internal')}</Badge> : NONE],
              [t('docker.col.created'), network.createdAt ? formatDate(network.createdAt) : NONE],
            ]}
          />
          <div>
            <h4 className="text-xs text-subtle uppercase tracking-wide mb-1">{t('docker.lst.attached')}</h4>
            {attached.length === 0 ? (
              <p className="text-sm text-muted">{t('docker.noContainers')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-subtle">
                      <th className="py-1 pr-4 font-medium">{t('docker.col.name')}</th>
                      <th className="py-1 pr-4 font-medium">{t('docker.col.ip')}</th>
                      <th className="py-1"><span className="sr-only">{t('docker.col.action')}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {attached.map(c => (
                      <tr key={c.id} className="border-t border-border/50">
                        <td className="py-1.5 pr-4 min-w-0">{go ? <button type="button" className={LINK} onClick={() => go({ tab: 'containers', container: c.id })}>{c.name}</button> : c.name}</td>
                        <td className="py-1.5 pr-4 font-mono text-xs">{c.ip || NONE}</td>
                        <td className="py-1.5 text-right whitespace-nowrap">
                          {can.admin && (
                            <button type="button" className={BUTTON} aria-label={`${t('docker.lst.disconnect')} ${c.name}`} title={why(rules?.disconnect)} disabled={!rules?.disconnect.enabled || busy !== null} onClick={() => disconnect(c)}>
                              {t('docker.lst.disconnect')}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {can.admin && (
            <form onSubmit={connect} className="flex flex-wrap items-end gap-2" aria-label={t('docker.lst.connectContainer')}>
              <label className="text-xs text-muted space-y-1 min-w-[10rem] flex-1 sm:max-w-xs">
                {t('docker.lst.selectContainer')}
                <select className={INPUT} value={container} onChange={e => setContainer(e.target.value)} disabled={!rules?.connect.enabled || candidates.length === 0} title={why(rules?.connect) ?? (candidates.length === 0 && all.data ? t('docker.lst.noneToConnect') : undefined)}>
                  <option value="">{t('docker.lst.choose')}</option>
                  {candidates.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="text-xs text-muted space-y-1 min-w-[8rem] flex-1 sm:max-w-[14rem]">
                {t('docker.lst.alias')}
                <input className={INPUT} value={alias} onChange={e => setAlias(e.target.value)} autoComplete="off" spellCheck={false} disabled={!rules?.connect.enabled} />
              </label>
              <button type="submit" className={PRIMARY_BUTTON} title={why(rules?.connect)} disabled={!rules?.connect.enabled || !container || busy !== null}>{t('docker.lst.connect')}</button>
            </form>
          )}
        </>
      )}
      {dialog}
    </section>
  );
}
