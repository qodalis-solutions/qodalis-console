import PageHeader from '../../components/PageHeader';
import ErrorBoundary from '../../components/ErrorBoundary';
import { Cli, CliConfigProvider } from '@qodalis/react-cli';
import { useI18n } from '../../i18n';
import { Skeleton, SkeletonGroup } from '@qodalis/console-kit';
import { useConsoleCli } from './useConsoleCli';

export default function TerminalPage() {
  const { t } = useI18n();
  const { options, services, modules, onReady } = useConsoleCli();

  return (
    <div className="flex flex-col h-full">
      <PageHeader title={t('terminal.title')} subtitle={t('terminal.subtitle')} />
      <div className="flex-1 p-4 sm:p-6 min-h-0">
        <div className="h-full bg-surface border border-border rounded-xl overflow-hidden p-3">
          <ErrorBoundary label={t('terminal.title')}>
            {modules === undefined ? (
              <TerminalSkeleton />
            ) : (
              <CliConfigProvider options={options} services={services}>
                <Cli
                  modules={modules}
                  style={{ height: '100%' }}
                  onReady={onReady}
                />
              </CliConfigProvider>
            )}
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}

/** Place of the terminal (a prompt and a few lines) while the session check answers. */
function TerminalSkeleton() {
  return (
    <SkeletonGroup className="p-4 space-y-2.5">
      {['40%', '65%', '30%', '55%'].map((width, i) => <Skeleton key={i} className="h-3" style={{ width }} />)}
    </SkeletonGroup>
  );
}
