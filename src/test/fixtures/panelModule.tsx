import { useState } from 'react';
import { defineExtension } from '@qodalis/console-kit';

/** A module with a panel that holds state: built like a real module, it carries its own React. */
function Panel({ onClose }: { onClose(): void }) {
  const [n, setN] = useState(0);
  return (
    <div data-testid="module-panel">
      module panel {n}
      <button onClick={() => setN(n + 1)}>more</button>
      <button onClick={onClose}>close panel</button>
    </div>
  );
}

export default defineExtension(() => null, { panel: { label: 'Assistant', icon: '✨', component: Panel } });
