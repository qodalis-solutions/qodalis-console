import Modal from './Modal';
import { shortcutLabel, type ShortcutBinding } from '../shortcuts';

/** A dialog that lists shortcuts: what each does and its keys. Lives under `components/` so a module's Tailwind scan finds its classes. */
export default function ShortcutSheet({ open, onClose, bindings, title }: {
  open: boolean;
  onClose: () => void;
  bindings: readonly Pick<ShortcutBinding, 'keys' | 'label'>[];
  title: string;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 items-center">
        {bindings.map(binding => (
          <div key={binding.keys + binding.label} className="contents">
            <dt className="text-text">{binding.label}</dt>
            <dd className="flex items-center gap-1 justify-end">
              {shortcutLabel(binding.keys).map((key, i) => (
                <kbd key={i} className="px-1.5 py-0.5 rounded border border-border bg-control text-xs font-mono text-heading">{key}</kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
