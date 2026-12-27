import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  API_PAGE_SIZES, Badge, CHIP_CLASS, CodeEditor, ErrorState, Pagination, SearchBox, SkeletonList, copyText, useClampPage, useConsole, useQueryParams, useQueryPaging,
} from '@qodalis/console-kit';
import { getAccess, MASKING_MODES, type AccessFlag, type AccessLevel, type DataExplorerAccess, type DataExplorerSource } from '../api';
import { kindOf, termsOf } from '../capabilities';
import { useI18n, type Translate } from '../i18n';
import type { Tab } from '../state/tabs';
import { noun, nouns } from '../terms';
import { failureOf, type Failure } from '../tree/useObjects';
import { BUTTON } from '../ui';

type Variant = 'success' | 'warning' | 'error' | 'info' | 'neutral';

/** The tone of a summary word: reading is plain, rights that change things are a warning, none of them is the safe side. */
export function toneOf(kind: 'read' | 'write' | 'ddl' | 'admin', word: AccessLevel | AccessFlag): Variant {
  if (word === 'unknown') return 'neutral';
  if (kind === 'read') return word === 'none' ? 'neutral' : 'info';
  return word === 'none' || word === 'no' ? 'success' : 'warning';
}

/** Whether the account can change anything: it may write or change the structure or administer the server. */
export function canChange(a: Pick<DataExplorerAccess, 'summary'>): boolean {
  const s = a.summary;
  return s.write === 'all' || s.write === 'some' || s.ddl === 'yes' || s.admin === 'yes';
}

/** "Connects as postgres · reads all · writes all": one line for the source card; `tone` is warning when the account can change a read-only source or is a superuser. */
export function accessLine(t: Translate, a: DataExplorerAccess): { text: string; warning: boolean } {
  const read = t(`access.line_read_${a.summary.read}`);
  const write = t(`access.line_write_${a.summary.write}`);
  const parts = [t('access.lineAs', { name: a.account.name }), read, write];
  if (a.account.superuser) parts.push(t('access.lineSuperuser'));
  return { text: parts.join(' · '), warning: a.account.superuser === true || (a.readOnlySource && canChange(a)) };
}

function SummaryBadge({ kind, word, t }: { kind: 'read' | 'write' | 'ddl' | 'admin'; word: AccessLevel | AccessFlag; t: Translate }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted" data-summary={kind}>
      <span>{t(`access.summary_${kind}`)}</span>
      <Badge variant={toneOf(kind, word)}>{t(`access.word_${word}`)}</Badge>
    </span>
  );
}

function Panel({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`rounded-xl border border-border bg-surface p-4 ${className}`}>
      <h3 className="text-[10px] text-subtle uppercase tracking-wider font-medium mb-2">{title}</h3>
      {children}
    </section>
  );
}

/** What the account may do on the source: who it is, the four summary words, how they meet the source's own setting, and the objects it may use. */
export default function AccessTab({ tab, source }: { tab: Tab; source: DataExplorerSource }) {
  const { t } = useI18n();
  const { fetch, notify } = useConsole();
  const terms = termsOf(source);
  const kind = kindOf(source);
  const things = nouns(t, terms.object);
  const paging = useQueryPaging({ prefix: `access-${tab.id}-`, sizes: API_PAGE_SIZES });
  const { page, pageSize: size } = paging;
  const [params, setParams] = useQueryParams();
  const qKey = `access-${tab.id}-q`;
  const q = params.get(qKey) ?? '';
  const setQ = (next: string) => setParams(prev => {
    const out = new URLSearchParams(prev);
    if (next) out.set(qKey, next);
    else out.delete(qKey);
    out.delete(`access-${tab.id}-page`);
    return out;
  });
  const [nonce, setNonce] = useState(0);
  // The request a Refresh asks to be sent with `refresh: true` (read by the effect without being used up, so a second run of it, as in StrictMode, asks the same; another page or search is another request)
  const forcedKey = useRef('');
  const [view, setView] = useState<{ key: string; data?: DataExplorerAccess; failure?: Failure } | null>(null);

  const requestKey = JSON.stringify([source.name, page, size, q, nonce]);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = forcedKey.current === requestKey;
    getAccess(fetch, source.name, { page: page + 1, size, ...(q ? { q } : {}), ...(refresh ? { refresh: true } : {}) }, controller.signal).then(outcome => {
      if (controller.signal.aborted || outcome.kind === 'cancelled') return;
      setView(outcome.kind === 'ok' ? { key: requestKey, data: outcome.data } : { key: requestKey, failure: failureOf(outcome) });
    });
    return () => controller.abort();
  }, [fetch, source.name, page, size, q, requestKey]);

  const data = view?.data;
  const failure = view?.key === requestKey ? view.failure : undefined;
  const loading = view?.key !== requestKey;
  useClampPage(paging, data?.objects.total);

  const refresh = () => {
    forcedKey.current = JSON.stringify([source.name, page, size, q, nonce + 1]);
    setNonce(n => n + 1);
  };

  if (failure) {
    const text = failure.code === 'not_supported' ? t('access.notSupported') : failure.code === 'forbidden' ? undefined : t('access.error');
    return (
      <div className="p-3">
        <ErrorState title={text} error={failure.code === 'not_supported' ? undefined : failure.message || undefined} onRetry={failure.code === 'not_supported' ? undefined : refresh} />
      </div>
    );
  }
  if (!data) return <div className="p-3"><SkeletonList items={6} label={t('access.loading')} /></div>;

  const a = data;
  const writeWord = a.summary.write;
  // The two layers: the source's own setting, and what the account itself may do
  const accountWrites = writeWord === 'all' || writeWord === 'some' || a.summary.ddl === 'yes' ? 'yes' : writeWord === 'unknown' || a.summary.ddl === 'unknown' ? 'unknown' : 'no';
  const hasNamespace = a.objects.items.some(item => item.namespace);
  const hasGrants = a.grants !== undefined || a.roles !== undefined;
  const grantLanguage = kind === 'relational' ? 'sql' : kind === 'document' ? 'json' : 'text';
  const copyGrants = async () => {
    const ok = await copyText((a.grants ?? []).join('\n'));
    notify(ok ? t('access.grantsCopied') : t('access.grantsCopyFailed'), ok ? 'success' : 'error');
  };
  const serverLine = [a.server.product, a.server.version].filter(Boolean).join(' ');
  const where = [a.account.host ? t('access.host', { host: a.account.host }) : '', a.account.database ? t('access.database', { database: a.account.database }) : ''].filter(Boolean);

  return (
    <div className="h-full overflow-auto" aria-busy={loading}>
      <div className={`p-3 space-y-3 max-w-5xl ${loading ? 'opacity-60' : ''}`}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="text-sm font-medium text-heading min-w-0 truncate" title={a.account.name}>{a.account.name}</h2>
          {a.account.superuser && <Badge variant="warning">{t('access.superuser')}</Badge>}
          {where.length > 0 && <span className="text-xs text-muted">{where.join(' · ')}</span>}
          {serverLine && <span className="text-xs text-subtle">{t('access.server', { server: serverLine })}</span>}
          <span className="flex-1" />
          <button type="button" className={BUTTON} onClick={refresh}>{t('dataExplorer.refresh')}</button>
        </div>

        <Panel title={t('access.summaryTitle')}>
          {a.readOnlySource && <p className="mb-2 text-xs text-muted">{t('access.readOnlyHere')}</p>}
          <div className="flex flex-wrap gap-x-5 gap-y-2" role="group" aria-label={t('access.summaryTitle')}>
            <SummaryBadge kind="read" word={a.summary.read} t={t} />
            <SummaryBadge kind="write" word={a.summary.write} t={t} />
            <SummaryBadge kind="ddl" word={a.summary.ddl} t={t} />
            <SummaryBadge kind="admin" word={a.summary.admin} t={t} />
          </div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted">
            <dt className="font-medium text-text">{t('access.word_all')}</dt><dd>{t('access.legend_all', { things })}</dd>
            <dt className="font-medium text-text">{t('access.word_some')}</dt><dd>{t('access.legend_some', { things })}</dd>
            <dt className="font-medium text-text">{t('access.word_none')}</dt><dd>{t('access.legend_none', { things })}</dd>
            <dt className="font-medium text-text">{t('access.word_unknown')}</dt><dd>{t('access.legend_unknown')}</dd>
            <dt className="font-medium text-text">{t('access.word_yes')} / {t('access.word_no')}</dt><dd>{t('access.legend_yesno')}</dd>
          </dl>
        </Panel>

        <Panel title={t('access.layersTitle')}>
          <table aria-label={t('access.layersTitle')} className="w-full text-xs">
            <thead>
              <tr className="text-left text-subtle border-b border-border"><th scope="col" className="py-1.5 pr-3 font-medium">{t('access.layer')}</th><th scope="col" className="py-1.5 font-medium">{t('access.layerAllows')}</th></tr>
            </thead>
            <tbody>
              <tr className="border-b border-border">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-muted">{t('access.layerSource')}</th>
                <td className="py-2"><Badge variant={a.readOnlySource ? 'info' : 'warning'}>{a.readOnlySource ? t('access.sourceReadOnly') : t('access.sourceWritable')}</Badge></td>
              </tr>
              <tr>
                <th scope="row" className="py-2 pr-3 text-left font-normal text-muted">{t('access.layerAccount')}</th>
                <td className="py-2"><Badge variant={accountWrites === 'yes' ? 'warning' : accountWrites === 'no' ? 'success' : 'neutral'}>{t(`access.account_${accountWrites}`)}</Badge></td>
              </tr>
            </tbody>
          </table>
          {source.masking && MASKING_MODES.includes(source.masking) && <p className="mt-3 text-xs text-muted" data-masking={source.masking}>{t(`access.masking_${source.masking}`)}</p>}
          {a.notes.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-muted list-disc pl-4" aria-label={t('access.notes')}>
              {a.notes.map((note, i) => <li key={i}>{note}</li>)}
            </ul>
          )}
        </Panel>

        <Panel title={t('access.grantsTitle')}>
          {hasGrants ? (
            <div className="space-y-3">
              {a.roles !== undefined && (
                <div className="flex flex-wrap items-center gap-1.5" aria-label={t('access.roles')} role="group">
                  <span className="text-xs text-muted mr-1">{t('access.roles')}</span>
                  {a.roles.length === 0 ? <span className="text-xs text-subtle">{t('access.noRoles')}</span> : a.roles.map(role => <span key={role} className={CHIP_CLASS}>{role}</span>)}
                </div>
              )}
              {a.grants !== undefined && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs text-muted">{t('access.grants')}</span>
                    <button type="button" className={BUTTON} onClick={() => void copyGrants()}>{t('access.copy')}</button>
                  </div>
                  <div className="rounded-lg border border-border overflow-hidden">
                    <CodeEditor language={grantLanguage} value={a.grants.join('\n')} onChange={() => undefined} readOnly label={t('access.grantsLabel')} minHeight="6rem" />
                  </div>
                </div>
              )}
            </div>
          ) : a.grantsHidden === true ? (
            <p className="text-xs text-subtle">{t('access.grantsHidden')}</p>
          ) : (
            <p className="text-xs text-subtle">{t('access.noGrants')}</p>
          )}
        </Panel>

        <Panel title={t('access.objectsTitle', { things: noun(t, terms.object, 2) })}>
          <div className="space-y-2">
            <SearchBox value={q} onApply={setQ} label={t('tree.searchObjects', { things })} className="sm:!w-64" inputClassName="!py-1 !text-xs" />
            {a.objects.items.length === 0 ? (
              <p className="text-xs text-subtle">{q ? t('tree.noMatches', { things, q }) : t('access.noObjects', { things })}</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table aria-label={t('access.objectsTitle', { things: noun(t, terms.object, 2) })} className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-subtle border-b border-border">
                      <th scope="col" className="px-3 py-2 font-medium">{capitalizeNoun(noun(t, terms.object))}</th>
                      {hasNamespace && <th scope="col" className="px-3 py-2 font-medium">{capitalizeNoun(noun(t, terms.namespace ?? 'schema'))}</th>}
                      <th scope="col" className="px-3 py-2 font-medium">{t('access.privileges')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.objects.items.map(item => (
                      <tr key={`${item.namespace ?? ''}\n${item.object}`} className="border-b border-border last:border-0 align-top">
                        <td className="px-3 py-2 text-text break-all">{item.object}</td>
                        {hasNamespace && <td className="px-3 py-2 text-muted">{item.namespace ?? ''}</td>}
                        <td className="px-3 py-2">
                          <span className="flex flex-wrap gap-1">{item.privileges.map(p => <span key={p} className={CHIP_CLASS}>{p}</span>)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination page={page} pageSize={size} total={a.objects.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={API_PAGE_SIZES} />
          </div>
        </Panel>
      </div>
    </div>
  );
}

const capitalizeNoun = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);
