import { useState } from 'react';
import ConfigEditor from './ConfigEditor';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';

/** The server's settings from its config providers: the whole editor, with its provider list and search. */
export default function ConfigPage() {
  const [dirty, setDirty] = useState(false);
  // Asks before leaving with unsaved edits (links, the tab); the same prompt as a plugin's page with settings
  const leaveDialog = useLeaveGuard(dirty);
  return (
    <>
      {leaveDialog}
      <ConfigEditor layout="page" onDirtyChange={setDirty} />
    </>
  );
}
