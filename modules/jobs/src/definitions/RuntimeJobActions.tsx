import { useState } from 'react';
import { ButtonGroup, useConfirm, useConsole } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { useNavigate } from '../router';
import { deleteDefinition, errorMessage, nameOfJobId } from './api';
import TestRunDialog from './TestRunDialog';

/**
 * Edit and Delete (`jobs:edit`) and Test run (`jobs:manage`) of a job made at runtime (origin `ui`); without `jobs:edit` the job opens read-only (View); a job from a file or from code has
 * none of them. Delete asks first and says what happens to the job's history.
 */
export default function RuntimeJobActions({ job, onChanged, onDeleted }: { job: { id: string; name: string; params?: import('@qodalis/console-kit').ParameterDef[] | null }; onChanged?: () => void; onDeleted?: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { notify, hasPermission } = useConsole();
  const canEdit = hasPermission('jobs:edit');
  const canManage = hasPermission('jobs:manage');
  const { confirm, dialog } = useConfirm();
  const [testing, setTesting] = useState(false);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    const ok = await confirm({
      title: t('definitions.delete.title', { name: nameOfJobId(job.id) }),
      message: t('definitions.delete.message'),
      confirmLabel: t('definitions.delete.confirm'),
      cancelLabel: t('definitions.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteDefinition(job.id);
      notify(t('definitions.delete.done', { name: nameOfJobId(job.id) }), 'success');
      onChanged?.();
      onDeleted?.();
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ButtonGroup
        label={t('definitions.actionsFor', { name: nameOfJobId(job.id) })}
        items={[
          canEdit
            ? { key: 'edit', label: t('definitions.edit'), ariaLabel: `${t('definitions.edit')}: ${nameOfJobId(job.id)}`, disabled: busy, onClick: e => { e.stopPropagation(); navigate(`/${encodeURIComponent(job.id)}/edit`); } }
            : { key: 'view', label: t('definitions.viewDefinition'), ariaLabel: `${t('definitions.viewDefinition')}: ${nameOfJobId(job.id)}`, disabled: busy, onClick: e => { e.stopPropagation(); navigate(`/${encodeURIComponent(job.id)}/edit`); } },
          ...(canManage ? [{ key: 'test', label: t('definitions.test.button'), ariaLabel: `${t('definitions.test.button')}: ${nameOfJobId(job.id)}`, disabled: busy, onClick: (e: { stopPropagation: () => void }) => { e.stopPropagation(); setTesting(true); } }] : []),
        ]}
        overflow={canEdit ? [{ key: 'delete', label: t('definitions.delete.button'), tone: 'danger' as const, disabled: busy, onSelect: () => void remove() }] : []}
      />
      {testing && <TestRunDialog job={job} onClose={() => setTesting(false)} onDone={onChanged} />}
      {dialog}
    </>
  );
}
