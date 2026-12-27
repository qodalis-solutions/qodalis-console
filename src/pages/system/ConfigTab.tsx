import { useState } from 'react';
import ConfigEditor from '../config/ConfigEditor';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';

/** The Configuration tab of the System page: the server's settings from its config providers, the whole editor. */
export default function ConfigTab() {
  const [dirty, setDirty] = useState(false);
  // Asks before leaving with unsaved edits (links, the tabs); the same prompt as a plugin's page with settings
  const leaveDialog = useLeaveGuard(dirty);
  return (
    <>
      {leaveDialog}
      <ConfigEditor layout="tab" onDirtyChange={setDirty} />
    </>
  );
}
