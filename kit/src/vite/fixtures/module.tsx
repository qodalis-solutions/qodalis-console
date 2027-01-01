// A module as a third party writes it: imports React and the kit like any app; the build (see ../plugin.test.ts) leaves them out.
import { useState } from 'react';
import { Modal, defineExtension, useConsole } from '@qodalis/console-kit';

function Page() {
    const [open, setOpen] = useState(true);
    const { user } = useConsole();
    return (
        <div>
            <p>{`Hello ${user.name}`}</p>
            <Modal open={open} onClose={() => setOpen(false)} title="Ask">
                inside
            </Modal>
        </div>
    );
}

export default defineExtension(Page);
