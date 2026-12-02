import { useCallback, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Badge, Spinner } from '@qodalis/cli-server-dashboard-kit';
import { getServerPlugin, PLUGINS_INSTALL_PERMISSION } from '../../api/serverMarketplace';
import { dependencyRows, splitRange, unmetDependencies } from '../../api/pluginDependencies';
import { useExtensions } from '../../context/ExtensionsContext';
import { useApi } from '../../hooks/useApi';
import { useI18n } from '../../i18n';
import type {
  InstalledPluginDto, PluginDeclarations, PluginDependencyKind, PluginDependencyState, PluginDependencyStatus, ServerPluginItem,
} from '../../types';
import { DEPENDENCY_KIND, DEPENDENCY_STATUS, dependencyLook, dependencyPath, useRangeText } from './dependencyText';
import { useServerPluginActions, type ServerActionTarget } from './useServerPluginActions';

const LINK = 'font-mono text-sm text-accent hover:underline break-all rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60';
const ACTION_PRIMARY = 'px-3 py-1.5 text-xs rounded-lg transition-colors inline-flex items-center gap-1.5 bg-primary text-on-primary '
  + 'hover:bg-primary/90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60';
const KIND_CHIP = 'shrink-0 text-[10px] uppercase tracking-wide text-subtle bg-control border border-border/75 px-1.5 py-0.5 rounded';

/** A dependency's status (met, missing, incompatible, …); "Declared" while the server does not report it. */
export function DependencyStatusBadge({ status, kind }: { status?: PluginDependencyStatus; kind?: PluginDependencyKind }) {
  const { t } = useI18n();
  if (!status) return <Badge variant="neutral">{t('dependencies.statusDeclared')}</Badge>;
  const look = dependencyLook(kind, status);
  return <Badge variant={look.variant} dot>{t(look.key)}</Badge>;
}

/** A plugin id linking to its details page (installed) or to the marketplace searching it (not installed). */
function PluginIdLink({ id, packages }: { id: string; packages: readonly InstalledPluginDto[] | null | undefined }) {
  const { t } = useI18n();
  const { path, installed } = dependencyPath(packages, id);
  return (
    <Link to={path} className={LINK} title={installed ? t('dependencies.openPlugin', { id }) : t('dependencies.findInMarketplace', { id })}>
      {id}
    </Link>
  );
}

function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-3">
      <h3 className="text-sm font-semibold text-heading">{title}</h3>
      {hint && <p className="text-xs text-subtle">{hint}</p>}
    </div>
  );
}

/**
 * "Dependencies": what the plugin requires (plugins and capabilities) and may use, each with its range and how this
 * server meets it, linked to the plugins; "It needs no other plugins" when it declares none.
 */
export function DependenciesSection({ plugin, packages }: {
  plugin: PluginDeclarations & { dependencies?: PluginDependencyState[] };
  packages: readonly InstalledPluginDto[] | null | undefined;
}) {
  const { t } = useI18n();
  const rangeText = useRangeText();
  const rows = dependencyRows(plugin);
  return (
    <section data-testid="dependencies-section">
      <SectionTitle title={t('dependencies.sectionTitle')} hint={t('dependencies.sectionHint')} />
      {rows.length === 0 ? (
        <p className="text-xs text-subtle">{t('dependencies.none')}</p>
      ) : (
        <ul className="bg-surface border border-border rounded-xl divide-y divide-border">
          {rows.map(row => (
            <li key={`${row.kind}:${row.id}`} data-testid="dependency-row" data-status={row.status ?? 'declared'}
              className="px-3 sm:px-4 py-2.5 flex items-start gap-3">
              <div className="flex-1 min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                {row.kind === 'capability'
                  ? <span className="font-mono text-sm text-text break-all">{row.id}</span>
                  : <PluginIdLink id={row.id} packages={packages} />}
                <span className={KIND_CHIP}>{t(DEPENDENCY_KIND[row.kind])}</span>
                {row.kind !== 'capability' && <span className="text-xs text-muted font-mono">{rangeText(row.range)}</span>}
                {row.order === 'before' && <span className="text-[11px] text-subtle">{t('dependencies.loadsBefore')}</span>}
              </div>
              {(row.version || (row.providedBy && row.providedBy.length > 0) || row.message) && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-subtle">
                  {row.version && <span>{t('dependencies.found', { version: row.version })}</span>}
                  {row.providedBy && row.providedBy.length > 0 && (
                    <span className="inline-flex flex-wrap items-center gap-1">
                      {t('dependencies.providedByLabel')}
                      {row.providedBy.map(id => <PluginIdLink key={id} id={id} packages={packages} />)}
                    </span>
                  )}
                  {row.message && <span className="text-muted">{row.message}</span>}
                </div>
              )}
              </div>
              {/* Its own column: on the first line whatever wraps beside it */}
              <span data-testid="dependency-status" className="shrink-0"><DependencyStatusBadge status={row.status} kind={row.kind} /></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "Required by": the plugins that do not load without this one, linked. */
export function RequiredBySection({ dependents, packages }: { dependents: string[]; packages: readonly InstalledPluginDto[] | null | undefined }) {
  const { t } = useI18n();
  return (
    <section data-testid="required-by-section">
      <SectionTitle title={t('dependencies.requiredByTitle')} hint={t('dependencies.requiredByHint')} />
      {dependents.length === 0 ? (
        <p className="text-xs text-subtle">{t('dependencies.requiredByNone')}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {dependents.map(id => (
            <li key={id} className="px-3 py-1.5 bg-surface border border-border rounded-lg"><PluginIdLink id={id} packages={packages} /></li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The marketplace's entries of the missing plugins this server may install (unknown or blocked ones left out). */
async function installableTargets(ids: string[]): Promise<ServerActionTarget[]> {
  const found = await Promise.all(ids.map(id => getServerPlugin(id).catch(() => null)));
  return found
    .filter((p): p is NonNullable<typeof p> => !!p && p.allowed && !!p.platform && p.autoInstall)
    .map((p: ServerPluginItem) => ({
      name: p.name, title: p.title, package: p.platform!.package, publisher: p.publisher, version: p.platform!.latest,
    }));
}

/** One line per unmet dependency: `contacts (missing)`, `messaging >=1.2 (found 1.1.0)`. */
function useProblemText(): (d: PluginDependencyState) => string {
  const { t } = useI18n();
  const rangeText = useRangeText();
  return useCallback((d: PluginDependencyState) => {
    const name = d.kind === 'capability' ? t('dependencies.capabilityName', { id: d.id }) : d.range && d.range !== '*' ? `${d.id} ${d.range}` : d.id;
    const status = t(DEPENDENCY_STATUS[d.status].key).toLowerCase();
    if (d.status === 'incompatible' && d.version) return t('dependencies.problemIncompatible', { name, version: d.version, range: rangeText(d.range) });
    return t('dependencies.problem', { name, status });
  }, [t, rangeText]);
}

/**
 * "Needs other plugins": what is missing or not loaded, and Install missing when the marketplace has the missing
 * plugins and the user may install (each through the install confirmation, with its own plan).
 */
export function NeedsDependencies({ title, dependencies, onChanged, className = '', action, badge = true }: {
  title: string;
  /** False where the status is already shown (a card's status badge). */
  badge?: boolean;
  dependencies?: PluginDependencyState[];
  /** After an install (the lists to load again). */
  onChanged?: () => void;
  className?: string;
  /** Another action next to Install missing (Configure on a card). */
  action?: ReactNode;
}) {
  const { t } = useI18n();
  const problemText = useProblemText();
  const canInstall = useExtensions().hasPermission(PLUGINS_INSTALL_PERMISSION);
  const unmet = unmetDependencies(dependencies);
  const missingIds = unmet.filter(d => d.kind === 'requires' && d.status === 'missing').map(d => d.id).join('\n');
  const installable = useApi(
    () => (canInstall && missingIds ? installableTargets(missingIds.split('\n')) : Promise.resolve([] as ServerActionTarget[])),
    [canInstall, missingIds],
  );
  const { run, busy, status } = useServerPluginActions(onChanged ?? (() => {}));

  async function installMissing() {
    for (const target of installable.data ?? []) {
      // Each one is confirmed with its plan; Cancel stops the rest
      if (!(await run('install', target))) break;
    }
  }

  return (
    <div data-testid="needs-dependencies" className={`space-y-2 ${className}`}>
      {badge && <Badge variant="warning" dot>{t('dependencies.statusNeedsDependencies')}</Badge>}
      <p className="text-xs text-warning">{t('dependencies.needsDependenciesHint')}</p>
      {unmet.length > 0 && (
        <ul className="text-[11px] text-muted font-mono break-all space-y-0.5">
          {unmet.map(d => <li key={`${d.kind}:${d.id}`}>{problemText(d)}</li>)}
        </ul>
      )}
      {(action || (installable.data && installable.data.length > 0) || (installable.loading && !!missingIds)) && (
        <div className="flex flex-wrap items-center gap-2">
          {action}
          {installable.loading && missingIds && <Spinner size={12} label={t('dependencies.checkingMarketplace')} />}
          {installable.data && installable.data.length > 0 && (
            <button
              type="button"
              onClick={() => void installMissing()}
              disabled={busy !== null}
              aria-label={t('dependencies.installMissingOf', { title })}
              className={ACTION_PRIMARY}
            >
              {t('dependencies.installMissing')}
            </button>
          )}
        </div>
      )}
      {status}
    </div>
  );
}

/** A plugin or capability of a version, with its range. */
function DeclaredItem({ id, range }: { id: string; range?: string }) {
  const { t } = useI18n();
  const rangeText = useRangeText();
  const split = range !== undefined ? splitRange(range) : null;
  return (
    <li className="inline-flex items-center gap-1.5 font-mono text-[11px] text-text bg-control border border-border/75 px-1.5 py-0.5 rounded">
      <span className="break-all">{id}</span>
      {split && <span className="text-subtle">{rangeText(split.range)}</span>}
      {split?.order === 'before' && <span className="text-subtle font-sans">· {t('dependencies.loadsBefore')}</span>}
    </li>
  );
}

function DeclaredGroup({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
      <span className="text-xs text-subtle sm:w-24 shrink-0">{title}</span>
      <ul className="flex flex-wrap gap-1.5">{children}</ul>
    </div>
  );
}

/** Requires, Optional and Provides of one marketplace version; nothing when the marketplace sends none of them. */
export function VersionDependencies({ version }: { version: PluginDeclarations & { version: string } }) {
  const { t } = useI18n();
  const requires = Object.entries(version.requires ?? {});
  const optional = Object.entries(version.optional ?? {});
  const capabilities = version.requiresCapability ?? [];
  const provides = version.provides ?? [];
  const none = requires.length + optional.length + capabilities.length + provides.length === 0;
  if (none) return <p data-testid="version-no-dependencies" className="text-xs text-subtle">{t('dependencies.versionNone')}</p>;
  return (
    <div className="space-y-2" data-testid="version-dependencies">
      {(requires.length > 0 || capabilities.length > 0) && (
        <DeclaredGroup title={t('dependencies.requiresTitle')} testId="version-requires">
          {requires.map(([id, range]) => <DeclaredItem key={id} id={id} range={range} />)}
          {capabilities.map(id => <DeclaredItem key={`cap:${id}`} id={t('dependencies.capabilityName', { id })} />)}
        </DeclaredGroup>
      )}
      {optional.length > 0 && (
        <DeclaredGroup title={t('dependencies.optionalTitle')} testId="version-optional">
          {optional.map(([id, range]) => <DeclaredItem key={id} id={id} range={range} />)}
        </DeclaredGroup>
      )}
      {provides.length > 0 && (
        <DeclaredGroup title={t('dependencies.providesTitle')} testId="version-provides">
          {provides.map(id => <DeclaredItem key={id} id={id} />)}
        </DeclaredGroup>
      )}
    </div>
  );
}

/**
 * A card's compact dependency lines: "Requires users, contacts" (the unmet ones marked) and "Required by site";
 * nothing when it has neither.
 */
export function DependencySummary({ plugin }: { plugin: PluginDeclarations & { dependencies?: PluginDependencyState[]; dependents?: string[] } }) {
  const { t } = useI18n();
  const hard = dependencyRows(plugin).filter(d => d.kind !== 'optional');
  const dependents = plugin.dependents ?? [];
  if (hard.length === 0 && dependents.length === 0) return null;
  return (
    <div data-testid="dependency-summary" className="mt-0.5 space-y-0.5 text-[11px] text-subtle">
      {hard.length > 0 && (
        <div data-testid="summary-requires" className="break-words">
          {t('dependencies.requiresLine')}{' '}
          {hard.map((d, i) => {
            const name = d.kind === 'capability' ? t('dependencies.capabilityName', { id: d.id }) : d.id;
            const unmet = d.status !== undefined && d.status !== 'ok';
            return (
              <span key={`${d.kind}:${d.id}`}>
                {i > 0 && ', '}
                <span className={`font-mono ${unmet ? 'text-warning' : 'text-muted'}`} title={d.status ? t(DEPENDENCY_STATUS[d.status].key) : undefined}>
                  {name}{unmet && ` (${t(DEPENDENCY_STATUS[d.status!].key).toLowerCase()})`}
                </span>
              </span>
            );
          })}
        </div>
      )}
      {dependents.length > 0 && (
        <div data-testid="summary-required-by" className="break-words">
          {t('dependencies.requiredByLine')} <span className="font-mono text-muted">{dependents.join(', ')}</span>
        </div>
      )}
    </div>
  );
}
