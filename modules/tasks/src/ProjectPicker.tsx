import { Select } from '@qodalis/console-kit';
import { useTasks } from './context';
import { useI18n } from './i18n';

export default function ProjectPicker({ selection }: { selection: { key: string | null; set: (key: string) => void } }) {
  const { t } = useI18n();
  const { projects } = useTasks();
  const list = projects ?? [];
  return (
    <Select<string>
      label={t('tasks.project.pick')}
      size="md"
      width="auto"
      value={selection.key}
      onChange={selection.set}
      options={[
        ...list.filter(p => !p.archived).map(p => ({ value: p.key, label: `${p.key} · ${p.name}` })),
        ...(list.some(p => p.archived) ? [{ label: t('tasks.project.archived'), options: list.filter(p => p.archived).map(p => ({ value: p.key, label: `${p.key} · ${p.name}` })) }] : []),
      ]}
    />
  );
}
