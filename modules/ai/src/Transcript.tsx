import { ErrorState, Modal, Spinner, BUTTON_CLASS } from '@qodalis/console-kit';
import MessageList from './MessageList';
import { errorMessage, type ConversationInfo } from './api';
import { OPEN_EVENT, activeKey } from './AssistantPanel';
import { useConversation } from './useConversation';
import { useI18n } from './i18n';
import { useConsole } from '@qodalis/console-kit';

/** A conversation of History, read in a dialog: nobody decides or types here; it can be handed to the panel to go on. */
export default function Transcript({ conversation, onClose }: { conversation: ConversationInfo; onClose(): void }) {
  const { t } = useI18n();
  const context = useConsole();
  const { view, loading, loadError, reload } = useConversation(conversation.id, { live: false });
  const handOver = () => {
    try {
      localStorage.setItem(activeKey(context.user.id), conversation.id);
    } catch {
      // storage unavailable: the panel cannot be told
    }
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: conversation.id }));
    context.notify(t('transcript.handedOver'), 'success');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={conversation.title || t('untitled')}
      size="lg"
      actions={
        <>
          <button type="button" onClick={onClose} className={BUTTON_CLASS}>{t('close')}</button>
          <button type="button" onClick={handOver} className={BUTTON_CLASS}>{t('transcript.continue')}</button>
        </>
      }
    >
      {loading && <Spinner />}
      {loadError != null && <ErrorState title={errorMessage(loadError)} onRetry={() => void reload()} />}
      <MessageList view={view} />
    </Modal>
  );
}
