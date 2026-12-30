import { useState } from 'react';
import { defineExtension } from '@qodalis/console-kit';

/** A module with a panel that holds state: built like a real module, it carries its own React. */
function Panel({ onClose }: { onClose(): void }) {
  const [n, setN] = useState(0);
  return (
    <button
      data-testid="module-panel"
      onClick={() => {
        setN(n + 1);
        onClose();
      }}
    >
      module panel {n}
    </button>
  );
}

export default defineExtension(() => null, { panel: { label: 'Assistant', icon: '✨', component: Panel } });
