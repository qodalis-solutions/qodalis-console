import { useEffect, useState } from 'react';
import { SchemaCodeEditor, ErrorState, SkeletonText, useApi, useConsole } from '@qodalis/console-kit';
import { exportYaml } from '../api';
import { useI18n } from '../i18n';
import type { FlowDefinition } from '../types';
import { BUTTON } from '../ui';

/** A definition as YAML, read-only, with a Copy button (versions and run details show the code this way). */
export default function CodePreview({ name, title, description, definition, label }: { name: string; title?: string; description?: string; definition: FlowDefinition; label?: string }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const [yaml, setYaml] = useState<string | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    exportYaml(api, { name, ...(title ? { title } : {}), ...(description ? { description } : {}), definition }).then(
      res => live && setYaml(res.yaml),
      err => live && setFailed(err),
    );
    return () => {
      live = false;
    };
  }, [api, name, title, description, definition, attempt]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(yaml ?? '');
      notify(t('flows.code.copied'), 'success');
    } catch {
      notify(t('flows.code.copyFailed'), 'error');
    }
  };

  if (failed) return <ErrorState title={t('flows.code.loadFailed')} error={failed} onRetry={() => { setFailed(null); setAttempt(n => n + 1); }} />;
  if (yaml === null) return <SkeletonText lines={6} label={t('flows.loading')} />;
  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <button type="button" className={BUTTON} onClick={() => void copy()}>{t('flows.code.copy')}</button>
      </div>
      <SchemaCodeEditor language="yaml" label={label ?? t('flows.code.label')} value={yaml} onChange={() => {}} readOnly minHeight="12rem" />
    </div>
  );
}
